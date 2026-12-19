"""Pair authored oral prompts with the corresponding day of each reviewed course."""
import hashlib
import json
from pathlib import Path

if __package__:
    from .learning import CATEGORIES, LEVELS
else:
    from learning import CATEGORIES, LEVELS


def answer_points(course_id, step):
    points = [e["body"] for e in step["explanation"][:2]]
    # These courses put the short direct answer before the worked example.
    if course_id in {"foundations", "vllm", "triton", "nccl", "pytorch-distributed"}:
        points.insert(0, step["lesson"])
    return points


def interview_bank(courses):
    bank = {"version": 1, "courses": [], "categories": CATEGORIES, "levels": LEVELS, "questions": []}
    seen = set()
    for course in sorted(courses, key=lambda c: c["number"]):
        cid = course["id"]
        prompts = PROMPTS.get(cid)
        # A newly published course may not yet have an interview track.
        if prompts is None:
            continue
        rows = prompts.strip().splitlines()
        if len(rows) != len(course["steps"]):
            raise ValueError(f"Check interview prompts for {cid}")
        bank["courses"].append({key: course[key] for key in ("id", "title", "level", "category")})
        for number, (row, step) in enumerate(zip(rows, course["steps"]), 1):
            ident = f"{cid}-day-{number}"
            if step["day"] != number or ident in seen:
                raise ValueError(f"Check interview day order for {ident}")
            seen.add(ident)
            primary_zh, follow_zh, primary_en, follow_en = row.split("|")
            item = {
                "id": ident, "course": cid, "day": number, "title": step["title"],
                "question": {"zh": primary_zh, "en": primary_en},
                "followUp": {"zh": follow_zh, "en": follow_en},
                "answer": answer_points(cid, step),
                "diagram": step["diagram"], "pitfall": step["troubleshooting"][PITFALL_INDEX.get(cid, 0)]
            }
            fields = [item["question"], item["followUp"], item["title"], *item["answer"],
                      item["diagram"]["title"], *item["diagram"]["nodes"], item["diagram"]["caption"],
                      item["pitfall"]["symptom"], item["pitfall"]["fix"]]
            if len(item["answer"]) < 2 or not all(field.get(k, "").strip() for field in fields for k in ("zh", "en")):
                raise ValueError(f"Incomplete interview material for {ident}")
            item["fingerprint"] = hashlib.sha256(json.dumps(item, sort_keys=True).encode()).hexdigest()
            bank["questions"].append(item)
    return bank


def build_interview(courses, out):
    bank = interview_bank(courses)
    folder = Path(out) / "interview"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "questions.json").write_text(json.dumps(bank, ensure_ascii=False, separators=(",", ":")) + "\n",
                                           encoding="utf-8")
    return bank


# Use the conceptual pitfall rather than generic lab setup advice.
PITFALL_INDEX = {"rsi-infra": 1, "foundations": 1, "vllm": 1}

# One row per day in syllabus order. Main question and follow-up in Chinese, then English.
PROMPTS = {
    "inference-101": """
一个按出现次数接龙的模型怎样逐块续写？|一百人同时发来消息，还要有哪些工作？|How does a frequency-based model continue text one piece at a time?|What else must happen to serve a hundred users at once?
开头没变，换批例句为什么会改变接龙结果？|下次使用时需要保存什么？|Why can different examples change the continuation of the same opening?|What should the model keep for next time?
同一句话为什么可能有两种 token 数？|换模型时为什么要核对词表？|Why can one sentence have two different token counts?|Why check the vocabulary when switching models?
从点击发送到显示回复，一条聊天消息经过哪里？|如何把浏览器和服务的记录对上？|Where does a chat message travel between Send and the reply appearing?|How would you match browser and server logs?
排队怎样影响第一块文字出现的时间？|从哪个时刻开始算用户等待？|How does a queue affect the time until the first piece of text appears?|When does the user's wait start?
流式回复的首块很快，整段就一定快吗？|怎样分别描述首块前后的等待？|Does a fast first chunk guarantee a fast streaming reply?|How do you measure the waits before and after it?
GPU 在回答问题时做什么？|模型已经能放下，为什么多一个人也可能耗尽显存？|What does the GPU do when answering a question?|Why might one more user exhaust memory even if the model fits?
浏览器报超时，能断定服务停止计算了吗？|统计完整回复比例时怎样处理这些请求？|Does a browser timeout prove the server stopped computing?|How do such requests affect the completion rate?
前面每人占用两秒，如何用变量和乘法算出自己的等待时间？|程序还应分别输出哪两个用户可见的时刻？|Each person ahead needs two seconds. How would you express your wait using a variable and multiplication?|Which two user-visible times should your program report?
两次回复同样长，怎样验证排队是否导致第二次更慢？|如何区分测到的现象和推测的原因？|How would you test whether queuing slowed the second of two equally long replies?|How would you distinguish observation from explanation?
""",
    "foundations": """
一次生成请求从输入到结束有哪些阶段？|怎样在时间线上定位第一段输出？|What stages does a generation request pass through?|Where would you mark the first output on a timeline?
怎样从张量维度估算 KV 缓存字节数？|如何用一个小例子核对公式中的倍数？|How do tensor dimensions determine KV cache size in bytes?|How would you check the factors on a tiny example?
怎样区分 TTFT、每个后续 token 的平均耗时和总延迟？|只报成功请求的 p95 会遗漏什么？|How do TTFT, mean time per subsequent token and end-to-end latency differ?|What does p95 over successful calls miss?
向量加法为什么容易受数据搬运限制？|矩阵乘法能怎样复用数据？|Why can data movement limit vector addition?|How can matrix multiplication reuse data?
先来先服务时，前一个长请求怎样影响后面的短请求？|把请求放进同一批会改变哪些时间？|How does a long request affect a short one behind it in FIFO order?|Which times can batching change?
看起来相似的输入能直接共用缓存吗？|命中前缀后还有哪些计算？|Can similar-looking inputs safely share a cache entry?|What work remains after a prefix hit?
除权重外，部署模型还要给哪些显存开销留空间？|预算不足时可以牺牲哪些能力？|What memory costs beyond weights belong in a deployment budget?|What capabilities might you trade away if it does not fit?
同事只发来一张吞吐截图，复现实验还缺什么？|重放同一输入与重复测量有何不同？|What does a throughput screenshot leave out of a reproducible benchmark?|How does replaying an input differ from repeating a measurement?
怎样从请求轨迹分离等待时间和执行时间？|怎样区分流量变大与服务变慢？|How do you separate queue time from execution time in a trace?|How would you distinguish higher demand from slower service?
如何让别人复核你的第一份系统实验？|三分钟答辩时会重点展示什么证据？|How would you make a first systems experiment independently checkable?|What evidence would you present in a three-minute defense?
""",
    "vllm": """
模拟客户端收到了固定回复，这能验证 vLLM 的哪些环节？|迁到 GPU 前需要核对和锁定什么？|What does a fixed mock reply verify about a vLLM setup?|What should you check and pin before moving to a GPU?
测试流式推理 API 时应记录哪些时刻？|超时或格式错误怎样进入结果？|Which timestamps would you capture for a streaming inference API?|How would you account for timeouts and malformed responses?
怎样估算一个请求的 KV 缓存占用？|为什么可用缓存会限制 vLLM 的调度？|How do you estimate one request's KV cache footprint?|Why does available cache constrain vLLM scheduling?
比较两组 vLLM 配置前应固定哪些负载条件？|p95 和吞吐各用了哪些样本与时间范围？|What workload conditions should stay fixed across two vLLM configurations?|Which samples and time windows define p95 and throughput?
重复提示词时前缀缓存省了哪部分工作？|怎样设计关闭、冷缓存、热缓存三组对照？|Which work can prefix caching save for repeated prompts?|How would you compare disabled, cold and warm caches?
提高并发上限等于提高到达率吗？|怎样单独测出调度参数的影响？|Does increasing the concurrency limit increase the arrival rate?|How would you isolate the effect of one scheduling parameter?
怎样用一小组浮点数展示量化误差？|这能说明模型质量和速度吗？|How would you illustrate quantization error on a handful of floats?|What could this tell you about model quality and speed?
一块卡放不下模型和单副本忙不过来，扩展方式有何不同？|用 CPU 拆分任务能验证张量并行性能吗？|How do you scale a model that cannot fit on one GPU versus a busy single replica?|Can splitting CPU tasks validate tensor-parallel performance?
用户报告请求失败，你会按哪些层次定位？|为什么要把失败也放进报表？|Which layers would you check when a user reports failed requests?|Why include failures in reports?
如何证明一个 vLLM 参数改善了首 token 延迟？|自动报告以外，还需要解释什么？|How would you show that a vLLM setting improved first-token latency?|What should you explain beyond the generated report?
""",
    "sglang": """
一条 SGLang 请求经过哪些组件？|为什么调参前要记录版本和模型身份？|Which components handle an SGLang request?|Why record versions and model identity before tuning?
聊天请求发出前怎样检查协议？|校验通过能证明真实服务正常吗？|How would you validate a chat request before sending it?|Does passing validation prove a live service works?
怎样设计能公平比较 SGLang 配置的请求集？|请求类型比例改变会如何影响整体 p95？|How would you build a fair SGLang workload comparison?|How can the request mix affect aggregate p95?
如何判断两个 token 序列能复用多少前缀？|缓存被淘汰后结果会怎样变化？|How much of two token sequences can share a prefix?|What changes after eviction?
长提示为什么可能阻塞正在生成的请求？|缩小 prefill 分块有什么代价？|How can a long prompt block ongoing generation?|What does smaller prefill chunking cost?
如何衡量量化还原后的数值误差？|为什么低误差不等于高速度？|How would you measure reconstruction error after quantization?|Why does low error tell you little about speed?
HiCache 分层查找如何减少重算？|CPU 层命中率应该用什么作分母？|How does hierarchical lookup in HiCache reduce recomputation?|Which denominator belongs in CPU-tier hit rate?
拆分 prefill 和 decode 后单请求要经历什么？|怎样判断传输是否抵消拆分收益？|What path does a request follow after separating prefill and decode?|When can transfer erase the savings?
怎样同时报告延迟、错误和超时？|如何证明请求在故障后恢复？|How would you report latency, errors and timeouts together?|What evidence shows requests recover after a fault?
如何设计一个可推翻的 SGLang 调优假设？|哪些产物能让别人重跑并质疑你的结论？|How would you make an SGLang tuning hypothesis falsifiable?|What artifacts let a reviewer rerun and challenge your result?
""",
    "dynamo": """
Dynamo 的控制面、请求面和数据面各管什么？|一个平面必须占一台机器吗？|What do Dynamo’s control, request and data planes handle?|Does each need its own host?
worker 已注册，何时能接流量？|仅凭扩容命令成功能判断吗？|When may a registered worker take traffic?|Does a successful scale command suffice?
怎样定义同时考虑成功和延迟的达标率？|快速报错的请求怎样计数？|How do you measure success within a latency target?|How do fast errors count?
Dynamo 该优先选缓存命中的 worker 吗？|怎样把排队时间算进去？|Should Dynamo prefer the worker with a cache hit?|How do you account for its queue?
怎样估算分离部署后的流水线吞吐上限？|传输最慢时增加 decode 副本有用吗？|What caps throughput in a disaggregated pipeline?|Would more decode replicas help if transfer is slowest?
迟到的注册事件为什么可能让下线节点复活？|怎样用代际判断是否采纳事件？|How can a late registration revive a removed worker?|How do generations guard against stale events?
扩容期间为何还会积压请求？|如何估计新副本就绪前的队列增长？|Why can queues grow while scaling out?|How would you estimate the backlog until new replicas are ready?
部署前怎样检查 GPU 总预算？|总量够为何仍可能无法放置副本？|How would you budget GPUs before deployment?|Why might replicas still fail to fit?
取消请求为何还会占着资源？|如何验证资源完成回收？|Why can a canceled request still hold resources?|How would you verify reclamation?
如何对比两种 Dynamo 路由方案的达标率？|哪些条件必须固定和公开？|How would you compare SLO attainment across two Dynamo routers?|What conditions must you fix and disclose?
""",
    "lmcache": """
LMCache 存的是哪类状态？|Connector 在哪里发挥作用？|What state does LMCache store?|Where does the connector come in?
Python 包可导入就能复用 KV 吗？|还要检查哪些 ABI 和模型兼容条件？|Does importing a Python package guarantee KV reuse?|Which ABI and model constraints remain?
怎样构造能区分两个模型版本的缓存键？|只把文本做哈希会遗漏什么？|How would you distinguish two model revisions in a cache key?|What does hashing text alone miss?
怎样用读写记录证明缓存复用？|延迟下降还可能有哪些原因？|What read and write records demonstrate cache reuse?|What else could lower latency?
只缓存完整块时，如何计算可复用长度？|最后不足一块会怎样？|How much of a sequence fits into complete cache chunks?|What happens to a partial tail?
怎样从对象大小和有效带宽估计取回时间？|什么时候重算更快？|How do size and effective bandwidth determine fetch time?|When is recomputation faster?
同名对象被淘汰后又写入有什么风险？|跨实例读取前如何检查代际？|Why is reinserting an evicted key risky?|How should a remote reader check generations?
复用已有 KV 与传送新 KV 有何不同？|两者在分离部署中能否同时发生？|How does KV reuse differ from moving fresh KV?|Can both occur in disaggregated serving?
缓存后端出错该拒绝还是重算？|回退怎样影响计算负载？|Should cache failure trigger rejection or recomputation?|What load does fallback add?
怎样实验证明某一缓存层值得启用？|如何让评审区分模拟结果与实测？|How would you test whether a cache tier pays off?|How should reviewers distinguish simulation from measurement?
""",
    "mooncake": """
Mooncake 传输引擎和对象存储各负责什么？|对象名由哪一层管理？|How do Mooncake’s transfer engine and object store differ?|Which layer owns object names?
为什么一次 TCP 接收可能拿不全对象？|怎样确认收到的字节正确？|Why might a single TCP receive miss part of an object?|How do you verify the received bytes?
异步提交后何时能改写源缓冲区？|提前覆盖怎样影响结果？|When can you reuse a source buffer after asynchronous submission?|What if you overwrite it early?
如何用写、读、删检验对象语义？|单进程测试能说明副本一致吗？|How do put, get and delete test object behavior?|Can a single process validate replica consistency?
怎样计算传输时间下界？|为何小对象可能远达不到标称带宽？|How do you bound transfer time from below?|Why can small objects fall short of peak bandwidth?
副本数如何影响物理容量预算？|副本都在一个故障域有何风险？|How does replication affect physical capacity?|What if replicas share a failure domain?
推理引擎接入共享 KV 前要对齐哪些条件？|传输成功就代表能正确复用吗？|What must match before an inference engine shares KV?|Does successful transport prove correct reuse?
租户名写进对象键能解决哪些问题？|为什么还要做权限检查？|What does a tenant prefix in an object key solve?|Why are permission checks still needed?
传输失败时应先确认哪些提交状态？|如何防止重试产生重复写入？|What commit state should you inspect after transfer failure?|How do you avoid duplicate writes on retry?
如何证明一条 KV 数据通路传对了数据？|报告应如何界定性能结论？|How do you demonstrate correct KV delivery?|What limits belong on performance claims?
""",
    "nccl": """
AllReduce、AllGather 和 ReduceScatter 的输出有何不同？|用 CPU 列表演算能证明什么？|How do AllReduce, AllGather and ReduceScatter outputs differ?|What can CPU lists verify?
全局 rank 和本地 rank 怎样映射到设备？|谁参与一次集合通信？|How do global and local ranks map to devices?|How does the communicator determine the participants?
GPU 数相同，通信速度为什么会不同？|比较路径前如何统一带宽单位？|Why can equal GPU counts give different communication speeds?|How do you normalize bandwidth units?
如何建立可信的 nccl-tests 基线？|为什么跑分前要先检查结果？|How do you establish a credible nccl-tests baseline?|Why check results before timing?
algbw 衡量什么？|为什么 busbw 需要按通信模式换算？|What does algbw measure?|Why does busbw depend on the collective pattern?
为何要扫描不同消息长度？|曲线拐点一定说明 NCCL 有缺陷吗？|Why sweep message sizes?|Does a bend in the curve prove an NCCL defect?
如何估计计算与通信完全重叠的时间下界？|哪些依赖会阻止重叠？|What is the time floor with ideal compute and communication overlap?|Which dependencies can prevent it?
合并小梯度如何节省通信开销？|为什么更大的 bucket 反而可能变慢？|How can combining small gradients reduce communication cost?|Why can a larger bucket slow things down?
多个 rank 挂起，先检查哪些协议条件？|怎样从小规模复现扩展排查？|What protocol checks come first when ranks hang?|How would you expand a minimal reproduction?
如何让人复算你的通信带宽？|怎样区分语义检查、模型估计和真机结果？|How could a reviewer recompute your bandwidth?|How do you separate semantics checks, estimates and hardware runs?
""",
    "triton": """
Triton 的一个 program 负责什么？|怎样从编号推导访问地址？|What work belongs to one Triton program?|How do you derive addresses from its ID?
向量长度不能整除块大小时怎么办？|只保护写操作足够吗？|How do you handle a partially filled vector block?|Is masking stores alone enough?
怎样为浮点输出设置误差容限？|如何避免宽容差掩盖索引错误？|How would you set floating-point tolerances?|How do you keep loose thresholds from hiding indexing bugs?
softmax 为何可以先减行最大值？|求最大值时越界元素应填什么？|Why subtract the row maximum in softmax?|How should masked lanes be filled for a maximum?
前向归一化如何计算均值和方差？|常数行为什么值得单测？|How do you compute mean and variance for forward normalization?|Why test constant rows?
矩阵乘法分块如何复用输入？|M、N、K 各控制哪个维度？|How does tiled matrix multiplication reuse inputs?|What dimensions do M, N and K control?
如何收窄自动调参的搜索空间？|错误但更快的配置怎样排除？|How do you bound an autotuning search?|How do you exclude fast but incorrect configurations?
CPU 时钟为何可能只测到 GPU 启动开销？|怎样划定计时与同步边界？|Why might a CPU clock measure only GPU launch overhead?|Where should timing and synchronization boundaries go?
主机端调用内核前要检查哪些输入条件？|空输入应该怎样处理？|Which input checks belong on the host before launch?|How would you handle empty inputs?
怎样证明融合算子在目标形状上可用？|怎样展示你独立修改和验证的部分？|How would you show a fused operator works on target shapes?|What independent changes and checks would you present?
""",
    "ray": """
Ray Core、Data、Train、Serve 的职责如何划分？|哪一层提供任务和 Actor？|How do Ray Core, Data, Train and Serve divide responsibilities?|Which layer provides tasks and actors?
每提交一个远程任务就等待会怎样？|任务乱序完成是否代表结果出错？|What if you wait immediately after each remote submission?|Does out-of-order completion imply wrong results?
对象引用和复制数据有何区别？|长期持有引用为什么可能增加内存压力？|How does an object reference differ from a copy?|How can long-lived references increase memory pressure?
Actor 如何保存状态？|进程失败后还能保证这些状态存在吗？|How does an actor hold state?|Does it survive process failure?
Ray 的 CPU 声明如何影响调度？|它能限制操作系统中的真实使用量吗？|How does a CPU request affect Ray scheduling?|Does it enforce physical CPU usage?
worker 很少，内存为何仍会耗尽？|怎样限制未完成的提交数？|How can memory run out with few workers?|How would you bound pending submissions?
Ray Data 按批处理为什么能减少开销？|批量太大会付出什么代价？|How does Ray Data batching reduce overhead?|What do oversized batches cost?
如何把批处理业务函数包装成在线服务？|超时和排队应该在哪里处理？|How would you serve a batch function online?|Where should timeouts and queues be handled?
重算任务为什么可能重复写外部系统？|怎样实现可重试的写入？|Why can task replay duplicate external writes?|How can you make writes retryable?
批处理和在线服务可以共享哪些逻辑？|两种路径应分别验证什么？|What logic can batch and online paths share?|What should each path verify separately?
""",
    "kubernetes": """
Kubernetes 如何把声明的副本数变成实际 Pod？|Deployment 在其中承担什么角色？|How does Kubernetes turn a desired replica count into running pods?|What role does a Deployment play?
requests 和 limits 分别用于什么？|CPU 与内存所允许的副本数不同该取哪个？|What are requests and limits for?|Which capacity wins if CPU and memory allow different replica counts?
GPU 怎样成为可调度资源？|清单中写了 GPU 为什么仍可能排队？|How do GPUs become schedulable resources?|Why might a pod requesting one stay pending?
模型文件怎样随工作负载保存和更新？|校验和相同能证明来源可靠吗？|How do you persist and update model files?|Do matching checksums prove a trusted origin?
模型加载很慢时如何配置三种探针？|何时应停止接流量而保留进程？|How would you use three probes for a slow-loading model?|When should traffic stop while the process stays alive?
怎样让客户端访问模型服务且尽量少暴露端口？|Service 找不到后端时先查什么？|How do you expose a model service minimally?|What would you check if a Service has no backends?
模型服务扩容该看哪些信号？|新副本预热会怎样影响决策？|What signals should drive model service scaling?|How does replica warm-up affect decisions?
怎样为滚动发布预留容量？|回滚时为什么要锁定版本？|How do you budget capacity for a rolling update?|Why pin versions for rollback?
Pod 一直无法提供服务，从哪里开始找证据？|如何区分调度和容器运行问题？|Where would you start investigating an unavailable pod?|How do you distinguish scheduling from runtime problems?
评审 AI 平台部署方案需要哪些材料？|如何交代访问、容量与回滚边界？|What belongs in an AI deployment review?|How would you document access, capacity and rollback limits?
""",
    "pytorch-distributed": """
分布式训练前为何要有单进程基线？|只保存最后的损失值够吗？|Why start from a single-process training baseline?|Is keeping only the final loss sufficient?
rank 和 world size 如何定义？|一次 collective 需要谁参与？|What are rank and world size?|Who participates in a collective?
DDP 平均各 rank 梯度何时等于全局样本均值？|批量不等时如何修正？|When does averaging DDP rank gradients match the global sample mean?|How do you correct unequal batches?
不能整除时分布式采样器怎样分配数据？|为什么每轮要更新 epoch？|How does a distributed sampler handle uneven data?|Why update the epoch each round?
torchrun 启动后为什么仍会等最慢的进程？|怎样检查进程到设备的映射？|Why can a torchrun job still wait on the slowest rank?|How do you check process-to-device mapping?
如何保持梯度累积前后的平均尺度一致？|何时同步和更新参数？|How do you preserve mean gradient scale during accumulation?|When should you synchronize and step?
怎样区分加速比与扩展效率？|为何不能直接减去全部通信时间？|How does speedup differ from scaling efficiency?|Why not subtract all communication time?
FSDP2 分片减少了哪些常驻状态？|为什么峰值显存不能直接除以卡数？|What persistent state does FSDP2 shard?|Why does peak memory not simply divide by GPU count?
只恢复模型权重能接着原来的下一步训练吗？|还要保存哪些随机和数据状态？|Can model weights alone reproduce the next training step?|What random and data state should you keep?
怎样证明分布式训练和基线语义一致？|如何说明哪些恢复验证还没做？|How do you show distributed training matches baseline semantics?|How do you disclose untested recovery cases?
""",
    "llm-d": """
llm-d 请求调度与模型执行怎样分工？|输出上限改变为何要重测？|How does llm-d separate scheduling from execution?|Why retest a new output limit?
如何筛出可接流量的端点？|候选为空能直接跨模型转发吗？|Which endpoints qualify for traffic?|Can an empty pool justify switching models?
怎样比较热缓存和短队列？|什么时候会选冷端点？|How do you weigh a hot cache against a short queue?|When might a cold endpoint win?
两个序列从中间分叉，怎样算共享前缀？|完整块限制会减少多少复用？|How do you count a prefix before two sequences diverge?|What does block alignment change?
LRU 如何更新最近使用顺序？|容量已满时新键挤掉谁？|How does LRU track recency?|Which key leaves when capacity runs out?
昨天的空队列能指导今天的路由吗？|遥测过期时怎样降级？|Can yesterday’s empty queue guide routing today?|How should stale telemetry trigger fallback?
如何计算 P/D 分离后的稳态请求容量？|传输带宽如何换成请求速率？|What sets steady request capacity after P/D separation?|How do you convert bandwidth into requests per second?
跨机传输 KV 要付哪些时间成本？|怎样判断本地重算更划算？|Which costs enter remote KV transfer time?|When is local recomputation cheaper?
怎样用阶段轨迹计算 TTFT？|总时长除以输出长度能替代吗？|How do you extract TTFT from a trace?|Can duration per output token substitute?
只看成功延迟为什么会误判可用性？|SLO 达标率的分母如何定义？|How can success-only latency distort availability?|Which denominator belongs in SLO attainment?
为何按请求数限流可能挡不住长输入？|如何按 token 预算做准入？|Why can request limits miss long inputs?|How would you admit work against a token budget?
请求超时为什么不应无限重试？|用户已收到部分回复时怎么办？|Why limit retries after a timeout?|What if part of the reply has already arrived?
启动、存活与就绪有什么区别？|模型正在预热时应该接流量吗？|How do startup, liveness and readiness differ?|Should a warming model accept traffic?
滚动升级时怎样估算可用副本下界？|新副本为何不能立即计入？|What is a conservative ready-replica bound during rollout?|Why discount new replicas initially?
怎样用排队信号驱动扩容？|缩容稳定窗口为什么能减少抖动？|How would you scale out from queue signals?|How does a scale-in window reduce churn?
按 2 比 1 分配请求意味着同样比例的 token 吗？|怎样验证租户公平性？|Does a 2-to-1 request share imply the same token split?|How do you check tenant fairness?
怎样演练所有端点失效？|端点恢复后如何判断演练通过？|How would you exercise total endpoint loss?|What shows recovery succeeded?
怎样计算每个达标请求的成本？|便宜的实例为什么可能更贵？|How do you price each request meeting its SLO?|Why can a cheaper instance cost more?
从模拟调度迁移到真实 llm-d 前要固定什么？|哪些结论必须重新测量？|What must you pin before moving to live llm-d?|Which claims need fresh measurements?
如何让评审重建你的路由决策？|自动报告还缺哪些个人分析？|How can reviewers reconstruct your routing decisions?|What analysis must you add to generated reports?
""",
    "moe-systems": """
MoE 怎样为每个 token 选择专家？|为什么要保存路由权重？|How does MoE select experts per token?|Why retain routing weights?
top-k 怎样改变 dispatch 工作项数量？|分桶后还要保留哪些身份？|How does top-k affect dispatch volume?|Which identities must survive bucketing?
线性专家如何用矩阵乘法处理一批 token？|它与完整 MoE 有何差距？|How does a linear expert process tokens by matrix multiplication?|What does it omit from a full MoE?
Combine 怎样重建原 token 顺序？|多个专家的结果如何合并？|How does combine restore token order?|How do you merge several expert outputs?
工作项总数正确，结果为什么仍可能错位？|如何注入一个身份错误来验证？|How can correct item counts hide misplaced outputs?|How would you inject an identity error?
平均专家负载为什么会掩盖同步等待？|还应观察哪个极值？|Why can mean expert load hide synchronization stalls?|Which extreme matters?
怎样从 token 数和 top-k 估算专家容量？|丢弃超量工作后语义会变吗？|How do token count and top-k affect expert capacity?|What changes when overflow is dropped?
分组 GEMM 如何处理不同专家的行数？|怎样估算补齐浪费？|How does grouped GEMM handle uneven expert rows?|How do you estimate padding waste?
如何为对称 INT8 量化选择缩放因子？|全零输入怎么处理？|How do you scale symmetric INT8 quantization?|What about all-zero inputs?
怎样度量低精度 MoE 输出与参考的差异？|参考值接近零时相对误差可靠吗？|How do you measure low-precision MoE output error?|Is relative error reliable near zero?
改变专家放置如何影响远端工作量？|比较布局时为什么要固定路由？|How does expert placement affect remote work?|Why freeze routes when comparing layouts?
怎样估算远端专家工作项的往返字节？|何时会重复计算 top-k？|How do you estimate round-trip bytes per remote expert item?|When would top-k get counted twice?
如何阅读 all-to-all 流量矩阵？|对角线上是什么工作？|How do you read an all-to-all traffic matrix?|What work lies on its diagonal?
怎样估算专家 GEMM 的算术强度？|如何借助 Roofline 判断瓶颈？|How do you estimate expert GEMM arithmetic intensity?|How does Roofline indicate a bottleneck?
通信和计算重叠后理想耗时是多少？|哪些依赖让下界难以达到？|What is ideal runtime with communication overlap?|Which dependencies prevent that bound?
增大批量为什么可能改善专家效率？|只看吞吐会遗漏什么延迟代价？|Why can larger batches improve expert efficiency?|Which latency cost might throughput hide?
如何给本机 MoE 模拟计时？|能把结果写成 GPU 吞吐吗？|How would you time a local MoE simulation?|Can you report GPU throughput from it?
怎样让 top-k 在同分时可复现？|如何独立检验加权聚合？|How do you make top-k ties reproducible?|How would you independently check weighted aggregation?
DeepEP 和 DeepGEMM 各处理哪个环节？|迁移前还需核对哪些条件？|Which stages do DeepEP and DeepGEMM handle?|What must you verify before migrating?
如何让别人复核 MoE 分析报告？|生成的报告骨架还缺什么？|How can others verify an MoE analysis?|What is missing from a generated report outline?
""",
    "post-training": """
推理服务如何接入后训练闭环？|奖励怎样影响下一轮策略？|How does inference fit in a post-training loop?|How do rewards affect the next policy?
如何检查训练与评测数据重叠？|换一个样本 ID 就能避免泄漏吗？|How do you detect overlap across training and evaluation?|Does renaming samples prevent leakage?
怎样分开判断回答格式与内容正确性？|如何发现奖励漏洞？|How do you separate format from correctness?|How would you expose a reward loophole?
采样时为何记录行为策略概率？|同一随机种子能保证完全复现吗？|Why log behavior probabilities during rollout?|Does a fixed seed guarantee exact replay?
response mask 应遮掉哪些位置？|不同长度回答怎样影响平均损失？|What should a response mask exclude?|How can response lengths affect mean loss?
组内优势如何从奖励计算？|全组满分还有什么学习信号？|How do rewards yield group-relative advantages?|What signal remains when everyone scores perfectly?
PPO 裁剪怎样作用于概率比？|为何还要单测负优势？|How does PPO clipping act on probability ratios?|Why test negative advantages separately?
参考策略在 KL 正则中有什么作用？|零概率为什么会带来问题？|What does a reference policy do in KL regularization?|Why are zero probabilities problematic?
训练和 rollout 分别占用哪些显存？|估计有余量为什么仍会 OOM？|Which memory costs belong to training and rollout?|Why might a budget still miss an OOM?
同步屏障怎样拖慢后训练？|理想流水线的收益为何只是估计？|How do barriers slow post-training?|Why are ideal pipeline gains estimates?
生产轨迹比消费快会怎样？|如何用有界队列施加反压？|What happens when rollouts outpace consumption?|How does a bounded queue apply backpressure?
怎样根据版本判断轨迹是否过旧？|来自未来的版本该怎么办？|How does version lag determine rollout staleness?|What about a future version?
发布模型权重前如何检查完整性？|为何要原子切换版本？|How do you verify weights before publication?|Why switch versions atomically?
重试怎样让奖励重复计入？|用什么身份去重？|How can retries double-count rewards?|What identity allows deduplication?
精确恢复后训练需要哪些状态？|如何验证恢复后的下一步？|What state supports exact post-training recovery?|How do you verify the next step?
标量策略如何利用奖励更新概率？|这个实验离真实大模型训练还差什么？|How can a scalar policy update probabilities from rewards?|What separates this from LLM training?
吞吐与有效吞吐为什么不同？|如何让尾延迟分位数可复算？|Why can throughput differ from goodput?|How do you make tail percentiles reproducible?
将本地实验迁到 verl 前如何核对接口？|为什么要锁定依赖版本？|How do you check interfaces before moving to verl?|Why pin dependencies?
AReaL 中的异步服务如何协作？|服务都健康时为什么训练还会停滞？|How do asynchronous AReaL services cooperate?|Why might healthy services still stall training?
怎样交付可复核的后训练实验？|怎样区分参考实现通过与自己实现通过？|What makes a post-training experiment reviewable?|How do you distinguish passing reference code from your own work?
""",
    "rsi-infra": """
改进参数和改进提案策略有什么区别？|一次搜索成功能证明递归改进吗？|How does tuning parameters differ from improving the proposer?|Does one successful search prove recursive improvement?
如何把“更快”写成可检查的任务契约？|谁能够修改正确性门槛？|How do you turn “faster” into a testable contract?|Who may change correctness gates?
为何要分开搜索、选择和留出任务？|用留出集挑策略会怎样？|Why separate search, selection and holdout tasks?|What if the holdout chooses the strategy?
如何为候选建立计时基线？|合成成本下降能证明 GPU 加速吗？|How do you time a candidate against a baseline?|Does lower synthetic cost prove GPU acceleration?
如何排除通过漏算换取速度的候选？|边界输入为什么重要？|How do you reject speedups from skipped work?|Why are boundary cases useful?
配置白名单能拦截什么？|为什么不能把它当作完整执行沙箱？|What can a configuration allowlist reject?|Why is it insufficient as an execution sandbox?
如何记录每轮搜索的预算？|超时或失败的尝试是否扣费？|How do you track each search round’s budget?|Do failed or timed-out attempts count?
如何描述有限的候选空间？|已试名单等于所有参数组合吗？|How do you describe a bounded candidate space?|Do attempted candidates cover every combination?
如何用配对复测减少机器漂移的影响？|只报告最快一次有什么偏差？|How do paired runs reduce machine drift effects?|What bias comes from reporting the fastest run?
速度和内存相互冲突时如何筛选方案？|为何先判断可行性？|How do you rank speed against memory use?|Why check feasibility first?
怎样从实验结果追溯父版本和配置？|还需要保留哪些数据身份？|How do you trace results to parent versions and settings?|Which data identities should you preserve?
任务已完成但确认丢失时如何恢复？|怎样避免重复扣费？|How do you recover work whose acknowledgment was lost?|How do you avoid charging twice?
候选自报通过为何还需要独立评分？|哪些评测条件必须由评估者控制？|Why independently score a self-reported success?|Which conditions must evaluators control?
哪些历史经验适合传给下一轮？|留出反馈为什么不能进入经验库？|Which historical observations should guide the next round?|Why exclude holdout feedback?
怎样用历史经验改变提案顺序？|哪些评分规则必须保持不变？|How can experience reorder proposals?|Which scoring rules must stay fixed?
怎样公平比较默认策略和经验策略？|留出任务上变差的结果该如何处理？|How would you compare default and experience-guided policies fairly?|What if holdout performance regresses?
局部改进迁移到 vLLM 要补测什么？|如何验证端到端收益？|Which measurements are missing before moving a local optimization to vLLM?|How would you verify end-to-end gains?
候选胜出就能直接上线吗？|怎样分开晋升、发布和回滚？|Can the winning candidate go straight to production?|How would you separate promotion, release and rollback?
只看赢家为什么无法判断搜索是否划算？|审计记录应包括哪些失败？|Why can the winner alone not justify search cost?|Which failures belong in the audit?
如何证明改进闭环可复核？|哪一项独立修改最能支持你的结论？|How would you make an improvement loop auditable?|What independent change would support your claim?
""",
}
