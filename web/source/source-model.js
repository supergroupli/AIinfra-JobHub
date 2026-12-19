// Every source range below was read at the recorded commit, independent of main.
const SourceTrails = (() => {
  const pair = (zh, en) => ({zh, en});
  const point = (name, path, start, end) => ({name, path, start, end});
  const v1 = "vllm/v1/";
  const asyncLLM = v1 + "engine/async_llm.py";
  const core = v1 + "engine/core.py";
  const scheduler = v1 + "core/sched/scheduler.py";
  const srt = "python/sglang/srt/managers/";
  const batches = srt + "scheduler.py";
  const policy = srt + "schedule_policy.py";
  const transfer = "mooncake-transfer-engine/";
  const multi = transfer + "src/multi_transport.cpp";
  const tcp = transfer + "src/transport/tcp_transport/tcp_transport.cpp";
  const trails = [
    {
      id: "vllm", name: "vLLM", day: 3, project: "vllm-cache",
      guide: "docs/contributing/README.md", repo: "vllm-project/vllm", tag: "v0.33.0", commit: "4ba787ec9959e566d3b587a796dff07673324da5",
      title: pair("一次请求，怎样变成第一段输出？", "How does a request produce its first output?"),
      scope: pair("跟踪 V1 异步引擎中一条新文本请求。限定 n = 1、普通 step 路径，先关闭缓存复用和推测解码。跨进程的箭头表示消息传递。", "Follow a new text request in the V1 async engine with n = 1 and the regular step path, without cache reuse or speculation. Process boundaries represent messages."),
      steps: [
        {
          title: pair("给输出留一个收件箱", "Create a mailbox for outputs"),
          body: pair("generate 在等待队列中取结果。先顺着 add_request 走，找到分配请求 ID、启动输出处理器和创建 RequestOutputCollector 的位置。单个候选使用同一条队列。", "The generator reads from a queue. Trace add_request to the assigned request ID, output handler and RequestOutputCollector. A single candidate uses the same queue throughout."),
          observe: pair("圈出 q 和 queue。哪个变量能把第一个结果送回调用者？", "Mark q and queue. Which object carries the first result back to the caller?"),
          refs: [point("AsyncLLM.generate", asyncLLM, 772, 802), point("add_request", asyncLLM, 521, 536)]
        },
        {
          title: pair("先登记，再交给引擎", "Register before sending"),
          body: pair("_add_request 先把队列交给本地 output_processor，再异步发给引擎核心。这样即使核心很快返回，也已经能按 ID 找到收件箱。核心把新请求加入调度器的等待队列。", "_add_request registers the queue with the local output processor before sending to the core. A fast reply can already find its mailbox. The core hands the request to the scheduler, which enqueues it."),
          observe: pair("在两个进程分别跟踪内部 request_id。首次入队和已有流式会话会走不同分支。", "Trace the internal request_id in both processes. Separate first admission from an existing streaming session."),
          refs: [point("_add_request", asyncLLM, 567, 584), point("EngineCore.add_request", core, 518, 558), point("Scheduler.add_request", scheduler, 2931, 2950)]
        },
        {
          title: pair("给这一步分配计算量", "Budget one step of computation"),
          body: pair("schedule 给每条请求分配本轮需要处理的 token 数。长提示词可以拆成多轮。step 启动模型执行、获取结果，必要时采样，再把结果交给 update_from_output 更新请求状态。", "schedule budgets input work per request. A long prompt may span several rounds. step launches execution, collects results, samples if needed, and passes the result to update_from_output."),
          observe: pair("在 core.py 第 678 行前观察 scheduler_output.num_scheduled_tokens 与 total_num_scheduled_tokens。记录每轮的分配量，别把它当成生成量。", "Before core.py line 678 inspect scheduler_output.num_scheduled_tokens and total_num_scheduled_tokens. Record work per step separately from generated tokens."),
          refs: [point("Scheduler.schedule", scheduler, 699, 725), point("EngineCore.step", core, 667, 697)]
        },
        {
          title: pair("按请求取回结果", "Route results back to each caller"),
          body: pair("后台任务从核心取回一批输出，分片交给 process_outputs，按请求推送到对应队列。generate 从 q 取走 RequestOutput，检查 finished，然后向外 yield。", "The background task reads a batch, passes chunks to process_outputs and routes results into per-request queues. generate consumes RequestOutput from q, checks finished and yields."),
          observe: pair("比较调度轮次、首次可见输出和最后一个 finished。分块预填充、输出合并都可能让轮次与回调次数不同。", "Compare scheduler rounds, first visible output and final finished. Chunked prefill and output coalescing can change the number of callbacks."),
          refs: [point("_run_output_handler", asyncLLM, 880, 912), point("yield out", asyncLLM, 789, 803)]
        }
      ],
      lab: {
        prompt: pair("提示词有 9 个 token，每轮最多处理 4 个。假设单请求独占预算，处理完最后一个输入块就能采样。首个采样结果最早在哪一轮出现？", "A 9-token prompt has a 4-token budget each round. One request owns the budget and can sample at the end of its last input chunk. When can the first sample appear?"),
        options: [pair("第 1 轮", "Round 1"), pair("第 3 轮", "Round 3"), pair("第 9 轮", "Round 9")],
        answer: 1,
        explanation: pair("三轮分别计算 4、4、1 个输入 token。前两轮还有未处理的上下文。真实首字延迟还包含排队、执行和回传时间。", "The three rounds consume 4, 4 and 1 input tokens. Context is incomplete after the first two. Real first-token latency also includes queueing, execution and delivery."),
        code: `def trace(prompt, budget):
    assert prompt > 0 and budget > 0
    done, rows = 0, []
    while done < prompt:
        work = min(budget, prompt - done)
        done += work
        rows.append((work, done == prompt))
    return rows

print(trace(9, 4))
assert trace(8, 4) == [(4, False), (4, True)]`,
        expected: "[(4, False), (4, False), (1, True)]",
        probe: {
          ref: point("EngineCore.step", core, 677, 678),
          code: `counts = scheduler_output.num_scheduled_tokens
print("scheduled", sum(counts.values()), scheduler_output.total_num_scheduled_tokens)`,
          task: pair("在第 677 行后按原缩进临时插入。用一条测试请求记录每轮的两个计数，验收时两者应始终相等。再回到 scheduler.py 第 1619 行寻找原因。", "Insert after line 677 at the same indentation. Send one test request. Verify that both counts match at every step and explain why using scheduler.py line 1619.")
        },
        change: pair("把打印参数改为 trace(9, 3)。再加入命中 2 个前缀 token 的场景，用 trace(9 - 2, 4) 表示剩余计算量。", "Print trace(9, 3). Then model a two-token prefix hit by passing the remaining work as trace(9 - 2, 4)."),
        check: pair("两组分配应为 [3, 3, 3] 和 [4, 3]，每组只有最后一项为 True。保存轮次表，并解释为什么减少计算轮次不保证首字延迟同比下降。", "Expect [3, 3, 3] and [4, 3], with True only on each final row. Save a table and explain why fewer rounds need not reduce latency proportionally."),
        debug: pair("如果 step 断点始终没命中，检查实际工作进程，以及是否走了同文件的 step_with_batch_queue 分支。运行真实引擎还需兼容模型及设备。", "If step never fires, check the worker process and the step_with_batch_queue branch in the same file. Engine runs also require a compatible model and device.")
      },
      issue: {
        number: 28498, level: pair("进阶 · 分布式复现", "Advanced · Distributed reproduction"),
        title: pair("数据并行启动时的端口冲突", "Port conflict during data-parallel startup"),
        advice: pair("原报告来自 v0.11.0，讨论里已有多人尝试。先核对已关闭的 PR 覆盖哪些调用点，再对照当前分支整理最小复现条件。只有仍可复现时才建议补回归测试。", "The report used v0.11.0 and several people have investigated. Check the closed PR’s scope against the current branch. Document minimal conditions and propose a regression test only if the problem persists."),
        prs: [[44813, "closed"]]
      }
    },
    {
      id: "sglang", name: "SGLang", day: 5, project: "sglang-workload",
      guide: "docs/docs/developer_guide/contribution_guide.mdx", repo: "sgl-project/sglang", tag: "v0.5.23", commit: "297e54fd105e974cdf401e5b4d20253a22c16f90",
      title: pair("排在队首，这一轮就能运行吗？", "Does first in line mean running this round?"),
      scope: pair("只看普通调度循环、文本预填充和单个候选的准入。先忽略重叠执行、抢占、分离式部署和外部缓存。预填充是模型处理输入提示词的阶段。", "Follow the normal scheduler loop and one text prefill candidate. Set aside overlap, preemption, disaggregation and external caches. Prefill processes the input prompt."),
      steps: [
        {
          title: pair("找到这一轮的执行对象", "Identify what actually runs"),
          body: pair("event_loop_normal 收请求后拿到一份 plan。running_batch 记录持续运行的请求，batch_to_run 才是当前交给 run_batch 的批次。能组建新预填充批次时，这条路径优先运行它。", "After ingesting requests, event_loop_normal gets a plan. running_batch tracks ongoing work, while batch_to_run goes to run_batch. This path prioritizes a new prefill batch when one is available."),
          observe: pair("在纸上分出等待队列、运行中批次和本轮批次三列。没有新预填充时，沿 decode 分支看旧请求如何继续。", "Draw three columns for waiting, running and selected work. Follow decode when there is no new prefill batch."),
          refs: [point("event_loop_normal", batches, 2026, 2049), point("get_next_batch_to_run", batches, 3970, 4007)]
        },
        {
          title: pair("排序只决定先看谁", "Ranking chooses whom to consider first"),
          body: pair("calc_priority 处理等待队列。普通先到先服务可以保留原顺序。按最长前缀匹配排序时，调度器计算可复用的前缀，还会考虑被临时降级的候选。", "calc_priority processes the waiting queue. Plain first-come-first-served can preserve its order. Longest-prefix matching computes reusable prefixes and also accounts for temporarily deprioritized candidates."),
          observe: pair("对比 FCFS 与 LPM 两个分支。确认当前策略，再记录排序前后的请求 ID。只凭提示词的总长度推不出命中长度。", "Compare FCFS and LPM. Check the active policy, then record request IDs before and after sorting. Prompt length alone cannot predict prefix hits."),
          refs: [point("calc_priority", policy, 213, 246), point("_get_new_batch_prefill_raw", batches, 4129, 4157)]
        },
        {
          title: pair("区分本条准入与下条预算", "Separate admission from remaining capacity"),
          body: pair("add_one_req 估算待算输入、未来输出和额外占用。候选可能在准入前被挡住，也可能先进入 can_run_list，再返回预算已耗尽的信号。两种情形都会停止继续挑选。", "add_one_req estimates input work, future output and overhead. A request may be rejected early or admitted into can_run_list before capacity runs out. Both paths can stop selection."),
          observe: pair("在第 1587 行附近跟进 _commit_prefill_admission，再看 budget_state 返回时列表是否已增加。只看返回值会误判。", "Step into _commit_prefill_admission near line 1587, then check list growth when budget_state returns. The verdict alone is ambiguous."),
          refs: [point("PrefillAdder.add_one_req", policy, 1395, 1445), point("budget_state", policy, 1587, 1590), point("_commit_prefill_admission", policy, 1685, 1701)]
        },
        {
          title: pair("把获准的请求组为批次", "Build the batch from admitted requests"),
          body: pair("调度器检查候选是否已在 can_run_list 末尾，从等待队列移走入选项，再用 init_new 和 prepare_for_extend 构建预填充批次。列表为空时不会创建这批任务。", "The scheduler checks whether the candidate is last in can_run_list, removes admitted entries from the queue, and builds the prefill batch via init_new and prepare_for_extend. An empty list skips batch creation."),
          observe: pair("在 scheduler.py 第 4276 行检查 res、req.rid 和 adder.can_run_list，再与新批次中的请求逐个核对。", "At scheduler.py line 4276 compare res, req.rid and adder.can_run_list with the requests in the resulting batch."),
          refs: [point("adder.add_one_req", batches, 4270, 4290), point("can_run_list", batches, 4305, 4357)]
        }
      ],
      lab: {
        prompt: pair("简化成只扣输入预算。A、B、C 依次需要 3、2、1 个 token，余量为 5。处理 B 后循环停止，哪些请求已获准？", "Charge only input work. A, B and C need 3, 2 and 1 tokens in that order. With 5 available, the loop stops after B. Which requests are admitted?"),
        options: [pair("仅 A", "Only A"), pair("三条都获准", "All three"), pair("A 和 B", "A and B")],
        answer: 2,
        explanation: pair("B 正好用完余量，先进入列表，之后才停止。下方 STOP 统一表示停止遍历。真实预算还包含输出预留、页对齐等限制。", "B consumes the balance and enters the list before selection stops. STOP abstracts ending the loop. Real budgets also account for output reserves, page alignment and other limits."),
        code: `def admit(queue, budget):
    chosen = []
    for name, cost in queue:
        if cost > budget:
            return chosen, "STOP"
        chosen.append(name)
        budget -= cost
        if budget == 0:
            return chosen, "STOP"
    return chosen, "DONE"

q = [("A", 3), ("B", 2), ("C", 1)]
print(admit(q, 5))
assert admit(q, 6) == (["A", "B", "C"], "STOP")`,
        expected: "(['A', 'B'], 'STOP')",
        probe: {
          ref: point("adder.add_one_req", batches, 4270, 4279),
          code: `chosen = adder.can_run_list
print("admitted", bool(chosen and chosen[-1] is req), "verdict", res.name)`,
          task: pair("在第 4274 行后按调用处缩进临时插入。对一组长短请求各跑一次宽松和紧张的预填充预算。核对每个 True 都对应入选列表的末项，记录停止选择时当前候选是否已加入。", "Insert after line 4274, aligned with the call. Run a mixed-length workload with generous and tight prefill budgets. Verify each True corresponds to the last entry in the admitted list. Record whether the candidate joined when selection stopped.")
        },
        change: pair("先改成 admit(q, 4)，然后固定预算为 4，把顺序改成 A、C、B。给两个输入都加断言。", "Try admit(q, 4), then reorder the queue to A, C, B with the same budget. Add assertions for both cases."),
        check: pair("两次都返回 STOP，入选列表分别为 [A] 和 [A, C]。交付一张表，列出每次停止时正在检查的候选、是否加入和剩余预算。", "Both return STOP, but chosen lists are [A] and [A, C]. Submit a table of the candidate at each stop, whether it joined, and the remaining budget."),
        debug: pair("若只在 event_loop_normal 下断点却无记录，确认是否启用 overlap。若候选根本没进 add_one_req，先查循环前的容量和过滤条件。", "If event_loop_normal does not fire, check whether overlap is enabled. If add_one_req is skipped, inspect capacity and candidate filters earlier in the loop.")
      },
      issue: {
        number: 18427, level: pair("入门 · 文档校验", "Beginner · Documentation review"),
        title: pair("检查文档和 Cookbook 中的重复内容", "Check for overlap between docs and the cookbook"),
        advice: pair("已有一次文档盘点和关联 PR。先核对文档迁移后的新地址，选一篇模型指南做对照，记录重复段落和应保留的唯一入口。发现差异后再与维护者确认范围。", "A contributor already audited these pages. Check post-migration URLs and compare one model guide with its cookbook entry. Document duplication and a canonical destination before agreeing on scope."),
        prs: [[39359, "closed"]]
      }
    },
    {
      id: "mooncake", name: "Mooncake", day: 3, project: "mooncake-transfer",
      guide: "CONTRIBUTING.md", repo: "kvcache-ai/Mooncake", tag: "v0.3.14", commit: "e1ea5d31bb5e46ff2df9f90e7c2fbaf52fcdee8c",
      title: pair("提交成功，数据就传完了吗？", "Does a successful submit mean delivery?"),
      scope: pair("跟随 Transfer Engine 的普通 TCP 路径。限定 use_tent_ 为 false、无分组、单批两条请求，假设内存已注册且目标可达。其他传输后端有各自的完成机制。", "Trace the Transfer Engine TCP path with use_tent_ false and two ungrouped requests in one batch. Assume registered memory and a reachable target. Other backends have their own completion mechanisms."),
      steps: [
        {
          title: pair("区分批次与任务", "Distinguish a batch from its tasks"),
          body: pair("分配容量 2 的批次时，allocateBatchID 先预留容器，实际任务列表仍为空。沿普通提交分支进入 impl_，再到 MultiTransport。", "allocateBatchID reserves room for two tasks but the task list starts empty. The regular submission branch delegates through impl_ to MultiTransport."),
          observe: pair("分别记录 batch_size 和 task_list.size()。调用 reserve 后，为什么还不能查询任务 0？", "Record batch_size and task_list.size() separately. Why is task 0 unavailable immediately after reserve?"),
          refs: [point("allocateBatchID", multi, 110, 123), point("TransferEngine::submitTransfer", transfer+"src/transfer_engine.cpp", 921, 950), point("impl_", transfer+"include/transfer_engine_impl.h", 146, 149)]
        },
        {
          title: pair("检查容量，选择传输方式", "Check capacity and dispatch to a transport"),
          body: pair("submitTransfer 检查剩余容量，再选择每条请求的传输后端。普通无分组路径下，每个条目创建一个任务，按后端聚合后调用 submitTransferTask。", "submitTransfer checks capacity before selecting transports. On this ungrouped path each entry creates one task. Tasks are collected by transport and sent via submitTransferTask."),
          observe: pair("若空批次容量只有 1，却一次提交两条，找出提前返回 TooManyRequests 的一行。确认它发生在任务创建之前。", "For two entries in a fresh batch of capacity one, locate the TooManyRequests return and verify it precedes task creation."),
          refs: [point("MultiTransport::submitTransfer", multi, 360, 380), point("submitTransferTask", multi, 406, 441)]
        },
        {
          title: pair("从任务追到传输片段", "Trace each task to its slice"),
          body: pair("TCP 在本例为每个任务准备一个片段。prepareTransfer 记录长度、目标和初始 PENDING 状态，再由 startTransfer 启动传输。此时调用方只知道提交结果。", "TCP prepares one slice per task here. prepareTransfer records its length, destination and initial PENDING state. startTransfer launches the transfer. The caller has a submission result at this point."),
          observe: pair("在第 577 行附近跟进 prepareTransfer，记下每条任务的 slice_count。区分片段状态和任务层的 WAITING。", "Step into prepareTransfer near line 577. Record slice_count per task and distinguish slice state from task-level WAITING."),
          refs: [point("TcpTransport::submitTransferTask", tcp, 570, 582), point("prepareTransfer", tcp, 610, 626)]
        },
        {
          title: pair("再查询结果，最后释放批次", "Poll for results before releasing the batch"),
          body: pair("getTransferStatus 的返回值表示查询是否成功。再读 status.s，片段未齐时为 WAITING，全部结束后根据失败数判断 FAILED 或 COMPLETED。上层还可叠加超时。", "getTransferStatus returns the outcome of the query. Inspect status.s separately. Unfinished slices give WAITING. Once all finish, failures decide between FAILED and COMPLETED. The wrapper also checks timeouts."),
          observe: pair("在 TCP 第 531 行比较每条任务的成功、失败和总片段数。正常成功路径等两条都完成后再释放。若返回 BatchCleanupDeferred，句柄已失效，缓冲区仍可能被占用。", "At TCP line 531 compare success, failure and total slices per task. On success release after both complete. BatchCleanupDeferred invalidates the handle while buffers may still be in use."),
          refs: [point("getTransferStatus", multi, 540, 559), point("TcpTransport::getTransferStatus", tcp, 514, 542), point("freeBatchID", multi, 125, 155)]
        }
      ],
      lab: {
        prompt: pair("两条任务都提交成功。每条各有一个片段，第一条已成功，第二条还没回调。假设未超时，能得出什么结论？", "Both tasks were submitted. Each has one slice. The first succeeded and the second has no callback yet. With no timeout, what can we conclude?"),
        options: [pair("第二条仍在等待", "Task 2 is still waiting"), pair("整个批次已成功", "The batch succeeded"), pair("第二条已失败", "Task 2 failed")],
        answer: 0,
        explanation: pair("第二条的成功和失败计数都是零，加起来小于一个片段。即便查询返回 OK，也要继续检查任务状态。", "The second task has zero successes and zero failures, fewer than its one slice. Even an OK query still requires checking task status."),
        code: `def status(ok, failed, total):
    assert total > 0 and min(ok, failed) >= 0
    assert ok + failed <= total
    if ok + failed < total:
        return "WAITING"
    return "FAILED" if failed else "COMPLETED"

tasks = [(1, 0, 1), (0, 0, 1)]
print([status(*row) for row in tasks])
assert status(0, 1, 1) == "FAILED"`,
        expected: "['COMPLETED', 'WAITING']",
        probe: {
          ref: point("TcpTransport::getTransferStatus", tcp, 531, 541),
          code: `LOG(INFO) << "slices " << success_slice_count << " ok "
          << failed_slice_count << " failed of " << task.slice_count;`,
          task: pair("在第 541 行返回前临时插入，重新构建本地 TCP 测试程序。用两条无分组任务各查一次完成态，核对每条成功数等于总片段数且失败为零。快速完成时可能看不到中间态。", "Insert just before the return on line 541 and rebuild the local TCP test. Query both ungrouped tasks at completion. On success each should have all slices successful and zero failed. Fast transfers may skip observable intermediate states.")
        },
        change: pair("把第二条改成 (0, 1, 1)，再试 (1, 0, 1)。给成功路径增加 all 检查，要求两条都为 COMPLETED。", "Change task two to (0, 1, 1), then (1, 0, 1). Gate the success path with all so both tasks must be COMPLETED."),
        check: pair("三轮记录的第二条应依次为 WAITING、FAILED、COMPLETED。只在第三轮报告整批成功。附上区分查询结果与任务结果的源码行。", "Log WAITING, FAILED and COMPLETED for task two across the three runs. Report overall success only for the third. Include the source lines distinguishing query and task status."),
        debug: pair("真实环境若断点不触发，先确认 TENT 分支和实际传输后端。这个 Python 练习不进行网络传输，也不模拟超时、并发或清理。", "If the breakpoint is missed, verify the TENT setting and selected transport. This Python exercise performs no network I/O and omits timeouts, concurrency and cleanup.")
      },
      issue: {
        number: 4399, level: pair("进阶 · 高可用测试", "Advanced · High-availability tests"),
        title: pair("备用节点恢复快照后，序列号指标是否一致？", "Does the sequence metric match a recovered snapshot?"),
        advice: pair("这是相邻的 Store 模块案例。已有修复合入，另有后续 PR。先读二者的测试，区分“恢复后没有新增日志”和“继续应用新日志”，确认还有遗漏再参与。", "This example concerns the adjacent Store module. A fix merged and a follow-up exists. Compare tests for recovery without new logs and continued replay. Check for remaining gaps before contributing."),
        prs: [[4402, "merged"], [6521, "open"]]
      }
    }
  ];
  function select(id) {
    return trails.find(item => item.id === id) || trails[0];
  }
  function sourceURL(trail, ref) {
    return `https://github.com/${trail.repo}/blob/${trail.commit}/${ref.path}#L${ref.start}-L${ref.end}`;
  }
  function issuesURL(trail, beginner = true) {
    const query = 'is:issue is:open ' + (beginner ? 'label:"good first issue" no:assignee ' : '') + 'sort:updated-desc';
    return `https://github.com/${trail.repo}/issues?q=${encodeURIComponent(query)}`;
  }
  return {trails, select, sourceURL, issuesURL, reviewed: "2026-12-20"};
})();
if (typeof module !== "undefined") module.exports = SourceTrails;
