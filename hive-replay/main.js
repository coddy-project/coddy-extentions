/**
 * Hive replay extension: a chat's subagent runs replayed as a beehive.
 *
 * The orchestrator (the session that owns the tasks) is the queen in the
 * centre cell. Every agent gets its own hexagon, filled outward from her in
 * spawn order; agents that exchanged peer messages are placed next to each
 * other. Every future agent is a larva until its spawn hatches it into a
 * worker bee (or a Goal drone, for goal-verifier); finished agents fold
 * into the single done-counter cell. At most twelve live cells are on
 * stage at any step, plus the queen and the counter.
 * Playback advances over beats (milestones solo, routine runs merged), and
 * a scrubber walks them: spawns, message flights (queen<->agent and
 * peer<->peer) and completions.
 */

const HEX_SIZE = 48;
const HEX_GAP_SCALE = 1.035;
const HEX_HALF_HEIGHT = (Math.sqrt(3) / 2) * HEX_SIZE;
const LAYOUT_MARGIN = 14;
const MIN_LAYOUT_WIDTH = 270;
const MIN_LAYOUT_HEIGHT = 235;
const BEE_BODY_PATH =
  "M -7.5 0 C -7.5 -3.6 -4.6 -5.4 -0.6 -5.4 C 3.6 -5.4 7 -2.6 7.8 0 C 7 2.6 3.6 5.4 -0.6 5.4 C -4.6 5.4 -7.5 3.6 -7.5 0 Z";
const ROOT_ID = "__root__";
const HIVE_REVEAL_LOOKAHEAD_BEATS = 16;
const HIVE_FOLD_GRACE_BEATS = 12;
const HIVE_LIVE_CAPACITY = 12;
const HIVE_DONE_CELL = { q: 0, r: 1 };
function ringCellsClockwise(ring) {
  const out = [];
  for (let q = -ring; q <= ring; q++) {
    for (let r = -ring; r <= ring; r++) {
      if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) === ring) {
        out.push({ q, r, angle: Math.atan2(Math.sqrt(3) * (r + q / 2), 1.5 * q) });
      }
    }
  }
  const start = -Math.PI / 2;
  out.sort((a, b) => {
    const da = (a.angle - start + Math.PI * 3) % (Math.PI * 2);
    const db = (b.angle - start + Math.PI * 3) % (Math.PI * 2);
    return da - db;
  });
  return out.map(({ q, r }) => ({ q, r }));
}
const HIVE_SLOT_CELLS = [
  { q: 0, r: -1 }, { q: 1, r: 0 }, { q: 1, r: -1 }, { q: -1, r: 0 }, { q: -1, r: 1 },
  ...ringCellsClockwise(2).slice(0, HIVE_LIVE_CAPACITY - 5),
];
const HIVE_REPLAY_SECONDS_AT_1X = 45;

const MESSAGES = {
  en: {
    toggle: "Hive replay",
    open: "Open hive replay",
    title: "Hive replay",
    loading: "Loading the replay…",
    empty: "No subagent runs in this chat yet, so there is nothing to replay.",
    noSession: "Open a conversation first, then open its hive.",
    coordinator: "Coordinator",
    restart: "Restart replay",
    prev: "Previous event",
    next: "Next event",
    prevMilestone: "Previous milestone",
    nextMilestone: "Next milestone",
    camera: "Camera",
    cameraFit: "Fit hive",
    cameraFollow: "Follow action",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    jumpToAgent: "Jump to agent",
    folded: "Folded",
    play: "Play replay",
    pause: "Pause replay",
    scrub: "Replay position",
    speed: "Replay speed",
    eventOf: "Event {current} of {total}",
    live: "Live now",
    aria: "Subagent activity replay: the orchestrator and its runs",
    spawned: "{agent} hatched",
    completed: "{agent}: {status}",
    doneOf: "{done} of {total} done",
    legend: "Who is who in the hive",
    queen: "Queen",
    orchestrator: "Orchestrator",
    roleLarva: "Larva",
    roleBee: "Worker bee",
    roleDrone: "Drone · Goal",
    peer: "peer message",
    "peerMessages.one": "{count} peer message",
    "peerMessages.other": "{count} peer messages",
    colorNote:
      "A bee's body colour is its own; its role is the glyph, and the cell outline shows its state.",
    openTranscript: "Show transcript",
    error: "Could not load this chat's runs.",
    "status.succeeded": "Succeeded",
    "status.failed": "Failed",
    "status.timedOut": "Timed out",
    "status.stopped": "Stopped",
    "status.orphaned": "Orphaned",
    "status.running": "Running",
    "status.queued": "Queued",
  },
  ru: {
    toggle: "Воспроизведение улья",
    open: "Открыть улей",
    title: "Воспроизведение улья",
    loading: "Загружаю воспроизведение…",
    empty: "В этом чате ещё нет запусков субагентов, воспроизводить нечего.",
    noSession: "Сначала откройте диалог, затем его улей.",
    coordinator: "Координатор",
    restart: "Начать воспроизведение заново",
    prev: "Предыдущее событие",
    next: "Следующее событие",
    prevMilestone: "Предыдущий ключевой момент",
    nextMilestone: "Следующий ключевой момент",
    camera: "Камера",
    cameraFit: "Весь улей",
    cameraFollow: "За действием",
    zoomIn: "Увеличить",
    zoomOut: "Уменьшить",
    jumpToAgent: "Перейти к субагенту",
    folded: "Свёрнуты",
    play: "Запустить воспроизведение",
    pause: "Остановить воспроизведение",
    scrub: "Позиция воспроизведения",
    speed: "Скорость воспроизведения",
    eventOf: "Событие {current} из {total}",
    live: "Идёт сейчас",
    aria: "Воспроизведение активности субагентов: оркестратор и его запуски",
    spawned: "Вылупилась: {agent}",
    completed: "{agent}: {status}",
    doneOf: "Готово {done} из {total}",
    legend: "Кто есть кто в улье",
    queen: "Матка",
    orchestrator: "Оркестратор",
    roleLarva: "Личинка",
    roleBee: "Рабочая пчела",
    roleDrone: "Трутень Goal",
    peer: "сообщение субагента",
    "peerMessages.one": "{count} сообщение между пчёлами",
    "peerMessages.few": "{count} сообщения между пчёлами",
    "peerMessages.many": "{count} сообщений между пчёлами",
    "peerMessages.other": "{count} сообщения между пчёлами",
    colorNote:
      "Цвет тела — личный цвет пчелы; роль показывает сам глиф, а рамка соты — состояние.",
    openTranscript: "Показать транскрипт",
    error: "Не удалось загрузить запуски этого чата.",
    "status.succeeded": "Успешно",
    "status.failed": "Ошибка",
    "status.timedOut": "Таймаут",
    "status.stopped": "Остановлена",
    "status.orphaned": "Осиротела",
    "status.running": "Выполняется",
    "status.queued": "В очереди",
  },
};

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[c]);
}

function parseMs(iso) {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function clip(text, max) {
  const value = (text || "").trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function wrapTitle(text, perLine) {
  const words = (text || "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= perLine || !current) current = candidate;
    else {
      lines.push(current);
      current = word;
    }
    if (lines.length === 2) break;
  }
  if (lines.length < 2 && current) lines.push(current);
  if (lines.length === 1) return [clip(lines[0] ?? "", perLine * 2)];
  lines[1] = clip(lines[1] ?? "", perLine);
  return lines;
}

function firstLine(content) {
  const raw = typeof content === "string" ? content : "";
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) return trimmed.length > 160 ? `${trimmed.slice(0, 159)}…` : trimmed;
  }
  return "";
}

function stripAgentPrefix(title, name) {
  const raw = (title || "").trim();
  const prefix = `agent ${name}:`;
  if (raw.toLowerCase().startsWith(prefix.toLowerCase())) {
    return raw.slice(prefix.length).trim();
  }
  const generic = /^agent\s+[^:\s][^:]*:\s*/i.exec(raw);
  return generic ? raw.slice(generic[0].length).trim() : raw;
}

function taskTitle(task) {
  return (
    (typeof task.label === "string" && task.label.trim()) ||
    (typeof task.title === "string" && task.title.trim()) ||
    ""
  );
}

function taskName(task) {
  const agent = task.agent && typeof task.agent === "object" ? task.agent : {};
  return (typeof agent.name === "string" && agent.name.trim()) || "";
}

function isDroneTask(task) {
  // Only the Goal supervisor's verifier child is a drone. Other system
  // runs (the memory subagent above all) are ordinary worker bees, even
  // though the pool also marks them `system`.
  return taskName(task) === "goal-verifier";
}

function isPlannedTask(task) {
  if (task.status === "queued") return true;
  return !task.running && !task.started_at && !task.finished_at;
}

function axialToPixel(q, r) {
  return {
    x: HEX_SIZE * 1.5 * q * HEX_GAP_SCALE,
    y: HEX_SIZE * Math.sqrt(3) * (r + q / 2) * HEX_GAP_SCALE,
  };
}

const RING_SLOTS = [
  { q: 0, r: -1 },
  { q: 1, r: 0 },
  { q: -1, r: 1 },
  { q: 1, r: -1 },
  { q: 0, r: 1 },
  { q: -1, r: 0 },
];
const NEIGHBORS = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

function axialCells(count) {
  const cells = [{ q: 0, r: 0 }];
  for (let ring = 1; cells.length < count; ring++) {
    if (ring === 1) {
      cells.push(...RING_SLOTS);
      continue;
    }
    const ringCells = [];
    for (let q = -ring; q <= ring; q++) {
      for (let r = -ring; r <= ring; r++) {
        if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) === ring) {
          const x = 1.5 * q;
          const y = Math.sqrt(3) * (r + q / 2);
          ringCells.push({ q, r, angle: Math.atan2(y, x) });
        }
      }
    }
    const start = -Math.PI / 2;
    ringCells.sort((a, b) => {
      const da = (a.angle - start + Math.PI * 3) % (Math.PI * 2);
      const db = (b.angle - start + Math.PI * 3) % (Math.PI * 2);
      return da - db;
    });
    for (const cell of ringCells) {
      if (cells.length >= count) break;
      cells.push(cell);
    }
  }
  return cells.slice(0, count);
}

function hexPoints(cx, cy, radius) {
  const points = [];
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    const x = Math.round((cx + radius * Math.cos(angle)) * 100) / 100;
    const y = Math.round((cy + radius * Math.sin(angle)) * 100) / 100;
    points.push(`${x},${y}`);
  }
  return points.join(" ");
}

/**
 * Builds the hive model from normalized SDK tasks plus per-child transcripts.
 * messagesByAgent maps agent id -> normalized SessionMessage[] (chronological).
 */
function buildModel(tasks, messagesByAgent) {
  const dated = [];
  const plannedUndated = [];
  const drones = [];
  for (const task of tasks) {
    if (!task || typeof task.id !== "string" || task.kind !== "agent") continue;
    const startedAt = parseMs(task.started_at);
    const row = { task, startedAt, drone: isDroneTask(task), planned: isPlannedTask(task) };
    if (row.drone) drones.push(row);
    else if (startedAt !== null) dated.push(row);
    else if (row.planned) plannedUndated.push(row);
  }
  dated.sort((a, b) => a.startedAt - b.startedAt || a.task.id.localeCompare(b.task.id));
  drones.sort(
    (a, b) =>
      (a.startedAt ?? Number.MAX_SAFE_INTEGER) - (b.startedAt ?? Number.MAX_SAFE_INTEGER) ||
      a.task.id.localeCompare(b.task.id),
  );
  plannedUndated.sort((a, b) => a.task.id.localeCompare(b.task.id));

  const anchorAt =
    dated.length > 0 ? dated[0].startedAt : drones.find((d) => d.startedAt !== null)?.startedAt ?? Date.now();

  const agents = [];
  const bySession = new Map();
  const addAgent = (row) => {
    const task = row.task;
    const agentInfo = task.agent && typeof task.agent === "object" ? task.agent : {};
    const name = taskName(task) || taskTitle(task) || "agent";
    let colorIndex = 0;
    for (let i = 0; i < task.id.length; i++) {
      colorIndex = (colorIndex * 31 + task.id.charCodeAt(i)) >>> 0;
    }
    colorIndex %= 8;
    const role = row.drone ? "drone" : row.planned ? "larva" : "bee";
    const agent = {
      id: task.id,
      taskId: task.id,
      sessionId:
        typeof agentInfo.session_id === "string" && agentInfo.session_id.trim()
          ? agentInfo.session_id.trim()
          : null,
      name,
      label: stripAgentPrefix(taskTitle(task), name) || taskTitle(task) || name,
      title: taskTitle(task),
      colorIndex,
      role,
      planned: row.planned,
      startedAt: row.startedAt ?? anchorAt,
      dated: row.startedAt !== null,
      finishedAt: task.running ? null : parseMs(task.finished_at),
      status: typeof task.status === "string" ? task.status : "",
      running: task.running === true,
      waiting: task.running === true && !!task.pending_permission,
      slotIndex: -1,
      slotBeat: null,
      revealBeat: 0,
      spawnBeat: null,
      completeBeat: null,
      foldBeat: null,
    };
    agents.push(agent);
    if (agent.sessionId) {
      const list = bySession.get(agent.sessionId) ?? [];
      list.push(agent.id);
      bySession.set(agent.sessionId, list);
    }
    return agent;
  };
  for (const row of dated) addAgent(row);
  for (const row of plannedUndated) addAgent(row);
  for (const row of drones) addAgent(row);

  // Disambiguate identical labels inside one definition name.
  const labelCounts = new Map();
  for (const agent of agents) {
    const key = `${agent.name}\u0000${agent.label.slice(0, 16)}`;
    labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1);
  }
  const labelSeen = new Map();
  for (const agent of agents) {
    const key = `${agent.name}\u0000${agent.label.slice(0, 16)}`;
    if ((labelCounts.get(key) ?? 0) > 1) {
      const seen = (labelSeen.get(key) ?? 0) + 1;
      labelSeen.set(key, seen);
      if (seen > 1) agent.label = `${agent.label.slice(0, 10).trimEnd()}·${seen}`;
    }
  }

  const order = new Map(agents.map((a, i) => [a.id, i]));
  const events = [];
  const peerEdges = new Map();
  const peerQueued = [];
  const addPeerEdge = (fromId, toId) => {
    if (!fromId || !toId || fromId === toId) return;
    const a = peerEdges.get(fromId) ?? new Map();
    a.set(toId, (a.get(toId) ?? 0) + 1);
    peerEdges.set(fromId, a);
    const b = peerEdges.get(toId) ?? new Map();
    b.set(fromId, (b.get(fromId) ?? 0) + 1);
    peerEdges.set(toId, b);
  };

  for (const agent of agents) {
    // A planned (undated) run never hatched inside this snapshot: it stays a
    // larva for the whole replay instead of spawning at the anchor time.
    // The spawn is placed below, once the agent's first own event is known:
    // started_at can lag the child's first message, and the flight must
    // never head for a cell that has not appeared yet.
    const rows = messagesByAgent[agent.id] ?? [];
    let firstOwnAt = Number.POSITIVE_INFINITY;
    const noteOwn = (at) => {
      if (at < firstOwnAt) firstOwnAt = at;
    };
    rows.forEach((row, i) => {
      const raw = row.raw && typeof row.raw === "object" ? row.raw : {};
      const at = parseMs(String(raw.created_at ?? raw.createdAt ?? ""));
      if (at === null) return;
      const role = String(raw.role ?? row.role ?? "").trim().toLowerCase();
      const text = firstLine(row.text ?? raw.content ?? raw.text);
      if (role === "user" || role === "assistant") {
        if (role === "assistant") {
          // Sender side of a peer exchange lives in tool_calls on the
          // assistant row (subagent_message), often with empty text.
          const calls = Array.isArray(raw.tool_calls) ? raw.tool_calls : [];
          for (const call of calls) {
            const fn =
              call && typeof call === "object" ? (call.function ?? call) : null;
            if (!fn || fn.name !== "subagent_message") continue;
            let args = fn.arguments;
            if (typeof args === "string") {
              try {
                args = JSON.parse(args);
              } catch {
                args = null;
              }
            }
            const toSession =
              args && typeof args.session_id === "string" ? args.session_id : "";
            const targets = bySession.get(toSession) ?? [];
            const body = firstLine(
              args && typeof args.message === "string" ? args.message : "",
            );
            for (const toId of targets) {
              if (toId === agent.id) continue;
              noteOwn(at);
              peerQueued.push({
                id: `peer-out:${agent.id}:${at}:${toId}`,
                kind: "message",
                at,
                agentId: agent.id,
                fromId: agent.id,
                toId,
                peer: true,
                delivered: false,
                text: body,
              });
              addPeerEdge(agent.id, toId);
            }
          }
        }
        if (!text) return;
        const direction = role === "user" ? "in" : "out";
        noteOwn(at);
        events.push({
          id: `message:${agent.id}:${at}:${i}`,
          kind: "message",
          at,
          agentId: agent.id,
          fromId: direction === "in" ? ROOT_ID : agent.id,
          toId: direction === "in" ? agent.id : ROOT_ID,
          peer: false,
          text,
        });
        return;
      }
      if (role === "tool") {
        // Recipient side of a peer exchange: the subagent_peers poll result
        // is persisted as a tool row holding the PeerInbox JSON.
        let inbox = null;
        try {
          inbox = JSON.parse(row.text ?? "");
        } catch {
          inbox = null;
        }
        const sent = inbox && Array.isArray(inbox.messages) ? inbox.messages : null;
        if (sent) {
          for (const msg of sent) {
            const fromSession = typeof msg.from_id === "string" ? msg.from_id : "";
            const targets = bySession.get(fromSession) ?? [];
            const body = firstLine(msg.text);
            if (!body) continue;
            for (const fromId of targets) {
              if (fromId === agent.id) continue;
              noteOwn(at);
              events.push({
                id: `peer-in:${agent.id}:${at}:${fromId}:${body.slice(0, 24)}`,
                kind: "message",
                at,
                agentId: agent.id,
                fromId,
                toId: agent.id,
                peer: true,
                delivered: true,
                text: body,
              });
              addPeerEdge(fromId, agent.id);
            }
          }
        }
        return;
      }
    });
    if (agent.dated || agent.role === "drone") {
      const spawnAt = Number.isFinite(firstOwnAt)
        ? Math.min(agent.startedAt, firstOwnAt)
        : agent.startedAt;
      events.push({
        id: `spawn:${agent.id}:${spawnAt}`,
        kind: "spawn",
        at: spawnAt,
        agentId: agent.id,
      });
    }
    if (agent.finishedAt !== null) {
      events.push({
        id: `complete:${agent.id}:${agent.finishedAt}`,
        kind: "complete",
        at: agent.finishedAt,
        agentId: agent.id,
        status: agent.status,
      });
    }
  }

  // A delivered peer message supersedes its queued twin.
  const deliveredKeys = new Set(
    events
      .filter((e) => e.kind === "message" && e.peer && e.delivered)
      .map((e) => `${e.fromId}->${e.toId}:${(e.text || "").slice(0, 30)}`),
  );
  for (const queued of peerQueued) {
    const key = `${queued.fromId}->${queued.toId}:${(queued.text || "").slice(0, 30)}`;
    if (deliveredKeys.has(key)) continue;
    events.push(queued);
  }

  const KIND_RANK = { spawn: 0, message: 1, complete: 2 };
  events.sort(
    (a, b) =>
      a.at - b.at ||
      KIND_RANK[a.kind] - KIND_RANK[b.kind] ||
      (order.get(a.agentId) ?? 0) - (order.get(b.agentId) ?? 0) ||
      a.id.localeCompare(b.id),
  );
  // Playback beats: milestones (spawn/complete/peer) solo; consecutive
  // routine same-agent same-direction messages merge into one counted beat
  // whose representative is the run's last event (core hiveReplay.ts).
  const beats = [];
  const beatByEvent = new Array(events.length).fill(0);
  let routineBeat = -1;
  events.forEach((event, index) => {
    const milestone = event.kind !== "message" || event.peer;
    if (milestone) {
      routineBeat = -1;
      beatByEvent[index] = beats.length;
      beats.push({event, eventUpto: index + 1, count: 1, at: event.at});
      return;
    }
    const prev = routineBeat >= 0 ? events[routineBeat] : undefined;
    if (prev && prev.kind === "message" && !prev.peer &&
        event.kind === "message" && prev.agentId === event.agentId &&
        prev.direction === event.direction) {
      const beat = beats[beats.length - 1];
      beat.event = event; beat.eventUpto = index + 1;
      beat.count += 1; beat.at = event.at;
      beatByEvent[index] = beats.length - 1;
      return;
    }
    routineBeat = index;
    beatByEvent[index] = beats.length;
    beats.push({event, eventUpto: index + 1, count: 1, at: event.at});
  });
  const peerPrefix = [0];
  beats.forEach((beat, index) => {
    const isPeer = beat.event.kind === "message" && beat.event.peer && beat.count === 1;
    peerPrefix[index + 1] = (peerPrefix[index] ?? 0) + (isPeer ? 1 : 0);
  });

  // Lifecycle beat thresholds: reveal -> spawn -> complete -> fold, then
  // live-pool allocation (at most HIVE_LIVE_CAPACITY cells on stage).
  const spawnEventByAgent = new Map(), completeEventByAgent = new Map();
  events.forEach((event, index) => {
    if (event.kind === "spawn") spawnEventByAgent.set(event.agentId, index);
    if (event.kind === "complete") completeEventByAgent.set(event.agentId, index);
  });
  for (const agent of agents) {
    const se = spawnEventByAgent.get(agent.id);
    const ce = completeEventByAgent.get(agent.id);
    agent.spawnBeat = se !== undefined ? (beatByEvent[se] ?? null) : null;
    agent.completeBeat = ce !== undefined ? (beatByEvent[ce] ?? null) : null;
    agent.revealBeat = agent.spawnBeat === null ? 0 :
      Math.max(0, agent.spawnBeat - HIVE_REVEAL_LOOKAHEAD_BEATS + 1);
    agent.foldBeat = agent.completeBeat === null ? null :
      agent.completeBeat + 1 + HIVE_FOLD_GRACE_BEATS;
    agent.slotIndex = -1;
    agent.slotBeat = null;
  }
  const slotByCell = new Map(HIVE_SLOT_CELLS.map((cell, index) => [`${cell.q},${cell.r}`, index]));
  const slotOwner = new Map();
  const slotOrder = [...agents].sort((a, b) =>
    (a.spawnBeat ?? a.revealBeat) - (b.spawnBeat ?? b.revealBeat) ||
    a.revealBeat - b.revealBeat ||
    (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const agentByIdLocal = new Map(agents.map((a) => [a.id, a]));
  for (let cursor = 0; cursor <= beats.length; cursor++) {
    for (const agent of agents) {
      if (agent.slotBeat !== null && agent.foldBeat !== null && cursor >= agent.foldBeat &&
          agent.slotIndex >= 0 && slotOwner.get(agent.slotIndex) === agent.id) {
        slotOwner.delete(agent.slotIndex);
      }
    }
    for (const agent of slotOrder) {
      if (slotOwner.size >= HIVE_LIVE_CAPACITY) break;
      if (agent.slotBeat !== null || cursor < agent.revealBeat) continue;
      if (agent.foldBeat !== null && cursor >= agent.foldBeat) continue;
      let bestSlot = -1, bestScore = -Infinity;
      for (let slot = 0; slot < HIVE_SLOT_CELLS.length; slot++) {
        if (slotOwner.has(slot)) continue;
        const cell = HIVE_SLOT_CELLS[slot];
        const ring = Math.max(Math.abs(cell.q), Math.abs(cell.r), Math.abs(cell.q + cell.r));
        let score = -ring * 0.05;
        const peers = peerEdges.get(agent.id);
        for (const n of NEIGHBORS) {
          const ownerId = slotOwner.get(slotByCell.get(`${cell.q + n.q},${cell.r + n.r}`) ?? -1);
          if (!ownerId) continue;
          if (peers && peers.has(ownerId)) score += 3 * peers.get(ownerId);
          const other = agentByIdLocal.get(ownerId);
          if (other && other.name === agent.name) score += 1;
        }
        if (score > bestScore) { bestScore = score; bestSlot = slot; }
      }
      if (bestSlot < 0) break;
      agent.slotIndex = bestSlot;
      agent.slotBeat = cursor;
      slotOwner.set(bestSlot, agent.id);
    }
  }

  const startMs = events.length > 0 ? events[0].at : 0;
  const endMs = events.length > 0 ? events[events.length - 1].at : startMs;
  return { agents, events, beats, peerPrefix, peerEdges, startMs, endMs };
}

function layoutHive(model) {
  const slotCells = HIVE_SLOT_CELLS;
  const slotPos = slotCells.map((cell) => axialToPixel(cell.q, cell.r));
  const rawDone = axialToPixel(HIVE_DONE_CELL.q, HIVE_DONE_CELL.r);
  const agentPos = new Map();
  const agentCell = new Map();
  for (const agent of model.agents) {
    const slot = agent.slotIndex >= 0 ? slotCells[agent.slotIndex] : undefined;
    const pos = agent.slotIndex >= 0 ? slotPos[agent.slotIndex] : undefined;
    agentCell.set(agent.id, slot ?? HIVE_DONE_CELL);
    agentPos.set(agent.id, pos ?? rawDone);
  }

  const rawRoot = axialToPixel(0, 0);
  const points = [rawRoot, rawDone, ...slotPos];
  const minX = Math.min(...points.map((p) => p.x - HEX_SIZE));
  const maxX = Math.max(...points.map((p) => p.x + HEX_SIZE));
  const minY = Math.min(...points.map((p) => p.y - HEX_HALF_HEIGHT));
  const maxY = Math.max(...points.map((p) => p.y + HEX_HALF_HEIGHT));
  const contentWidth = maxX - minX;
  const contentHeight = maxY - minY;
  const width = Math.max(contentWidth + LAYOUT_MARGIN * 2, MIN_LAYOUT_WIDTH);
  const height = Math.max(contentHeight + LAYOUT_MARGIN * 2, MIN_LAYOUT_HEIGHT);
  const offsetX = (width - contentWidth) / 2 - minX;
  const offsetY = (height - contentHeight) / 2 - minY;
  const shift = (p) => ({ x: p.x + offsetX, y: p.y + offsetY });
  const root = shift(rawRoot);
  const donePos = shift(rawDone);
  const shiftedSlots = slotPos.map(shift);
  for (const agent of model.agents) {
    if (agent.slotIndex >= 0 && shiftedSlots[agent.slotIndex]) {
      agentPos.set(agent.id, shiftedSlots[agent.slotIndex]);
    }
  }

  return {
    width,
    height,
    root,
    center: { x: width / 2, y: height / 2 },
    agentPos,
    agentCell,
    donePos,
    doneCell: HIVE_DONE_CELL,
    slotCells,
    hexRadius: HEX_SIZE,
    hexPerimeter: HEX_SIZE * 6,
  };
}

// Beat-index snapshot (core hiveSnapshot): pure lookup, reversible scrubbing.
function snapshot(model, uptoBeat) {
  const beatCursor = Math.max(0, Math.min(uptoBeat, model.beats.length));
  const visible = new Set(), hatched = new Set(), done = new Set(), folded = new Set();
  let hiddenCount = 0, larvaCount = 0, workerCount = 0, droneCount = 0, foldedCount = 0;
  for (const agent of model.agents) {
    const isHatched = agent.spawnBeat !== null && beatCursor > agent.spawnBeat;
    if (isHatched) hatched.add(agent.id);
    if (agent.completeBeat !== null && beatCursor > agent.completeBeat) done.add(agent.id);
    if (agent.foldBeat !== null && beatCursor >= agent.foldBeat) { folded.add(agent.id); foldedCount++; continue; }
    if (beatCursor < agent.revealBeat || agent.slotBeat === null || beatCursor < agent.slotBeat) { hiddenCount++; continue; }
    visible.add(agent.id);
    if (!isHatched) larvaCount++;
    else if (agent.role === "drone") droneCount++;
    else workerCount++;
  }
  return {
    visible, hatched, done, folded,
    peerCount: model.peerPrefix[beatCursor] ?? 0,
    eventUpto: beatCursor === 0 ? 0 : (model.beats[beatCursor - 1]?.eventUpto ?? model.events.length),
    beatCursor, hiddenCount, larvaCount, workerCount, droneCount, foldedCount,
  };
}

function beatsPerSecond(totalBeats, speed) {
  if (totalBeats <= 0) return 0;
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
  const duration = Math.min(HIVE_REPLAY_SECONDS_AT_1X, Math.max(4.2, totalBeats * 0.18));
  return (totalBeats / duration) * safeSpeed;
}

function advanceBeats(totalBeats, elapsedMs, speed) {
  if (totalBeats <= 0 || elapsedMs <= 0) return 0;
  return Math.floor((elapsedMs / 1000) * beatsPerSecond(totalBeats, speed));
}

function milestoneBeats(model) {
  const out = [];
  model.beats.forEach((beat, index) => {
    const e = beat.event;
    if (e.kind === "spawn" || e.kind === "complete" || (e.kind === "message" && e.peer)) out.push(index);
  });
  return out;
}

function flightPath(from, to, centre) {
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  let nx = -(dy / dist);
  let ny = dx / dist;
  const awayX = mid.x - centre.x;
  const awayY = mid.y - centre.y;
  if (nx * awayX + ny * awayY < 0) {
    nx = -nx;
    ny = -ny;
  }
  const bow = dist * 0.18;
  const cx = mid.x + nx * bow;
  const cy = mid.y + ny * bow;
  const r = (n) => Math.round(n * 100) / 100;
  return `M ${r(from.x)} ${r(from.y)} Q ${r(cx)} ${r(cy)} ${r(to.x)} ${r(to.y)}`;
}

function controlPoint(from, to, centre) {
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  let nx = -(dy / dist);
  let ny = dx / dist;
  if (nx * (mid.x - centre.x) + ny * (mid.y - centre.y) < 0) {
    nx = -nx;
    ny = -ny;
  }
  const bow = dist * 0.18;
  return { x: mid.x + nx * bow, y: mid.y + ny * bow };
}

function quadraticPoint(from, control, to, at) {
  const u = 1 - at;
  return {
    x: u * u * from.x + 2 * u * at * control.x + at * at * to.x,
    y: u * u * from.y + 2 * u * at * control.y + at * at * to.y,
  };
}

function ease(value) {
  return value < 0.5 ? 2 * value * value : 1 - Math.pow(-2 * value + 2, 2) / 2;
}

function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return rest === 0 ? `${m}m` : `${m}m ${rest}s`;
}

function beeGlyph(kind) {
  const crown =
    kind === "queen"
      ? `<path class="hiveext-bee-crown" d="M -7.2 -4.2 L -6.1 -9.6 L -4.5 -5.1 L -3.1 -9.2 L -1.8 -4.9 L -0.5 -8.6 L 0.4 -4.3 C -1.9 -3.3 -5.4 -3.3 -7.2 -4.2 Z"/><circle class="hiveext-bee-crown-tip" cx="-6.1" cy="-9.8" r="0.95"/><circle class="hiveext-bee-crown-tip" cx="-3.1" cy="-9.4" r="0.95"/><circle class="hiveext-bee-crown-tip" cx="-0.5" cy="-8.8" r="0.95"/>`
      : kind === "drone"
        ? ""
        : `<path class="hiveext-bee-antenna" d="M -6.2 -3.8 Q -7.6 -6.2 -8.6 -7.4"/><circle class="hiveext-bee-antenna-tip" cx="-8.7" cy="-7.6" r="0.75"/><path class="hiveext-bee-antenna" d="M -4.6 -4.6 Q -5.2 -7 -4.4 -8.4"/><circle class="hiveext-bee-antenna-tip" cx="-4.3" cy="-8.6" r="0.75"/>`;
  const stinger = kind === "drone" ? "" : `<path class="hiveext-bee-detail" d="M 7.4 -0.8 L 10.7 0.35 L 7.4 1.2 Z"/>`;
  const eyes =
    kind === "drone"
      ? `<circle class="hiveext-drone-eye-ring" cx="-4.9" cy="-0.9" r="2.4"/><circle class="hiveext-drone-eye" cx="-4.9" cy="-0.9" r="1.7"/><circle class="hiveext-drone-eye-hi" cx="-5.5" cy="-1.5" r="0.55"/><circle class="hiveext-drone-eye-ring" cx="-1.8" cy="-0.4" r="1.9"/><circle class="hiveext-drone-eye" cx="-1.8" cy="-0.4" r="1.3"/><circle class="hiveext-drone-eye-hi" cx="-2.2" cy="-0.9" r="0.45"/>`
      : `<circle class="hiveext-bee-eye" cx="-4.7" cy="-0.5" r="1.05"/><circle class="hiveext-bee-eye-hi" cx="-5.05" cy="-0.9" r="0.34"/>`;
  const bodyClass = kind === "drone" ? "hiveext-drone-body" : "hiveext-bee-body";
  return `<g class="hiveext-bee-glyph" aria-hidden="true">
    <ellipse class="hiveext-bee-wing hiveext-bee-wing-back" cx="4.4" cy="-4.2" rx="3.1" ry="1.6" transform="rotate(-38 4.4 -4.2)"/>
    <ellipse class="hiveext-bee-wing" cx="1.6" cy="-5" rx="4.4" ry="2.1" transform="rotate(-38 1.6 -5)"/>
    ${crown}${stinger}
    <path class="${bodyClass}" d="${BEE_BODY_PATH}"/>
    <path class="hiveext-bee-shade" d="M -7.2 1.2 C -4.5 4.4 -0.5 5.2 2.2 4.7 C 4.8 4.2 6.9 2.2 7.7 0.2 C 6.7 2.9 4.2 4.9 0.4 5.2 C -3.4 5.5 -6.5 3.9 -7.2 1.2 Z"/>
    <path class="hiveext-bee-tail" d="M 5.2 -3.1 C 6.3 -1.9 7.3 -0.8 7.8 0 C 7.3 0.9 6.3 2.2 5.2 3.1 C 5.6 1.2 5.6 -1.2 5.2 -3.1 Z"/>
    <path class="hiveext-bee-stripe" d="M 0.1 -4.9 C 0.8 -2.2 0.8 2.2 0.1 4.9 L 2.7 4.7 C 3.2 2.1 3.2 -2.1 2.7 -4.7 Z"/>
    <path class="hiveext-bee-stripe" d="M 3.1 -4 C 3.6 -2 3.6 2 3.1 4 L 5.3 3.2 C 5.7 1.3 5.7 -1.3 5.3 -3.2 Z"/>
    ${eyes}
  </g>`;
}

function larvaGlyph() {
  return `<g class="hiveext-bee-glyph" aria-hidden="true">
    <path class="hiveext-larva-body" d="M -7.5 0.6 C -7.5 -2.8 -4.8 -4.6 -0.8 -4.6 C 3.4 -4.6 6.6 -2.6 7.2 0.6 C 6.6 3.4 3.4 5 -0.8 5 C -4.8 5 -7.5 3.2 -7.5 0.6 Z"/>
    <path class="hiveext-larva-seg" d="M -2.5 -3.9 C -1.9 -1.4 -1.9 1.6 -2.5 4.2"/>
    <path class="hiveext-larva-seg" d="M 1.2 -4.2 C 1.8 -1.6 1.8 1.8 1.2 4.5"/>
    <path class="hiveext-larva-seg" d="M 4.6 -3.2 C 5 -1.4 5 1.2 4.6 3.4"/>
    <circle class="hiveext-larva-head" cx="-5.9" cy="-0.6" r="1.5"/>
    <circle class="hiveext-bee-eye-hi" cx="-6.3" cy="-1.1" r="0.4"/>
  </g>`;
}

export function activate(coddy) {
  coddy.i18n.registerMessages("en", MESSAGES.en);
  coddy.i18n.registerMessages("ru", MESSAGES.ru);
  const t = (key, vars) => coddy.i18n.t(key, vars);

  const panel = coddy.ui.registerPanel({
    id: "hive",
    title: t("title"),
    placement: "slide-over",
    mount: (element) => mountHive(element, coddy, t),
  });
  const menu = coddy.ui.registerMenuItem({
    id: "open",
    title: t("open"),
    onSelect: () => coddy.ui.openPanel("hive"),
  });

  const button = document.createElement("button");
  button.type = "button";
  button.className = "hiveext-toggle";
  button.textContent = "🐝";
  button.title = t("toggle");
  button.setAttribute("aria-label", t("toggle"));
  button.addEventListener("click", () => coddy.ui.openPanel("hive"), { signal: coddy.signal });
  const anchorHandle = coddy.ui.onAnchor("chat.header", (box) => {
    if (box && !box.contains(button)) box.append(button);
  });

  return () => {
    anchorHandle.remove();
    menu.remove();
    panel.remove();
    button.remove();
  };
}

function mountHive(element, coddy, t) {
  element.innerHTML = `<p class="hiveext-note">${esc(t("loading"))}</p>`;
  let disposed = false;
  let timer = null;
  let flightTimer = null;
  let flightEventId = "";
  let flightProgress = 1;
  element.addEventListener("hiveext-cleanup", () => {}, { signal: coddy.signal });

  const cleanupTimers = () => {
    if (timer !== null) window.clearTimeout(timer);
    if (flightTimer !== null) window.clearInterval(flightTimer);
    timer = null;
    flightTimer = null;
  };

  void (async () => {
    const sessionId = coddy.sessions.current();
    if (!sessionId) {
      if (!disposed) element.innerHTML = `<p class="hiveext-note">${esc(t("noSession"))}</p>`;
      return;
    }
    let rootName = t("coordinator");
    try {
      const rows = await coddy.sessions.list({ limit: 200 });
      const row = Array.isArray(rows) ? rows.find((r) => r && r.id === sessionId) : undefined;
      if (row && typeof row.title === "string" && row.title.trim() && !row.title.startsWith("sess_")) {
        rootName = row.title.trim();
      }
    } catch {
      /* fall back to the localized coordinator label */
    }
    let pool;
    try {
      pool = await coddy.tasks.list(sessionId);
    } catch {
      if (!disposed) element.innerHTML = `<p class="hiveext-note">${esc(t("error"))}</p>`;
      return;
    }
    if (disposed) return;
    const tasks = Array.isArray(pool.tasks) ? pool.tasks : [];
    const agentTasks = tasks.filter(
      (task) => task && task.kind === "agent" && (parseMs(task.started_at) !== null || isDroneTask(task) || isPlannedTask(task)),
    );
    const messagesByAgent = {};
    await Promise.all(
      agentTasks.map(async (task) => {
        const childId =
          task.agent && typeof task.agent.session_id === "string" && task.agent.session_id.trim()
            ? task.agent.session_id.trim()
            : null;
        if (!childId) {
          messagesByAgent[task.id] = [];
          return;
        }
        try {
          const rows = await coddy.sessions.messages(childId);
          messagesByAgent[task.id] = Array.isArray(rows) ? rows : [];
        } catch {
          messagesByAgent[task.id] = [];
        }
      }),
    );
    if (disposed) return;
    const model = buildModel(tasks, messagesByAgent);
    if (model.agents.length === 0) {
      element.innerHTML = `<p class="hiveext-note">${esc(t("empty"))}</p>`;
      return;
    }
    renderStage(element, coddy, t, model, rootName, {
      cleanupTimers,
      setTimer: (fn, ms) => {
        timer = window.setTimeout(fn, ms);
      },
      flightCtl: { get id() { return flightEventId; }, set id(v) { flightEventId = v; }, get progress() { return flightProgress; }, set progress(v) { flightProgress = v; }, setFlightTimer(fn, ms) { flightTimer = window.setInterval(fn, ms); }, clearFlightTimer() { if (flightTimer !== null) window.clearInterval(flightTimer); flightTimer = null; } },
      isDisposed: () => disposed,
    });
  })();

  return () => {
    disposed = true;
    cleanupTimers();
    element.replaceChildren();
  };
}

function renderStage(element, coddy, t, model, rootName, ctl) {
  const layout = layoutHive(model);
  const total = model.beats.length;
  const agentById = new Map(model.agents.map((a) => [a.id, a]));
  const reduced =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  element.innerHTML = `
    <div class="hiveext" data-testid="hiveext">
      <div class="hiveext-controls">
        <button type="button" class="hiveext-control" data-testid="hiveext-restart" aria-label="${esc(t("restart"))}" title="${esc(t("restart"))}">⏮</button>
        <button type="button" class="hiveext-control" data-testid="hiveext-prev" aria-label="${esc(t("prev"))}" title="${esc(t("prev"))}">◀︎</button>
        <button type="button" class="hiveext-control" data-testid="hiveext-play" aria-label="${esc(t("play"))}" title="${esc(t("play"))}" aria-pressed="false">▶</button>
        <button type="button" class="hiveext-control" data-testid="hiveext-next" aria-label="${esc(t("next"))}" title="${esc(t("next"))}">▶︎</button>
        <button type="button" class="hiveext-control" data-testid="hiveext-prev-milestone" aria-label="${esc(t("prevMilestone"))}" title="${esc(t("prevMilestone"))}">|◀</button>
        <button type="button" class="hiveext-control" data-testid="hiveext-next-milestone" aria-label="${esc(t("nextMilestone"))}" title="${esc(t("nextMilestone"))}">▶|</button>
        <button type="button" class="hiveext-control" data-testid="hiveext-zoom-out" aria-label="${esc(t("zoomOut"))}" title="${esc(t("zoomOut"))}">−</button>
        <button type="button" class="hiveext-control" data-testid="hiveext-zoom-in" aria-label="${esc(t("zoomIn"))}" title="${esc(t("zoomIn"))}">+</button>
        <input class="hiveext-scrubber" data-testid="hiveext-scrubber" type="range" min="0" max="${total}" step="1" value="0" aria-label="${esc(t("scrub"))}"/>
        <select class="hiveext-speed" data-testid="hiveext-speed" aria-label="${esc(t("speed"))}">
          <option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option><option value="8">8×</option><option value="16">16×</option>
        </select>
        <select class="hiveext-speed hiveext-camera" data-testid="hiveext-camera" aria-label="${esc(t("camera"))}" title="${esc(t("camera"))}">
          <option value="fit">${esc(t("cameraFit"))}</option>
          <option value="follow">${esc(t("cameraFollow"))}</option>
        </select>
        <select class="hiveext-speed hiveext-jump" data-testid="hiveext-jump" aria-label="${esc(t("jumpToAgent"))}" title="${esc(t("jumpToAgent"))}">
          <option value=""></option>
        </select>
      </div>
      <p class="hiveext-status" data-testid="hiveext-status"></p>
      <svg class="hiveext-canvas" data-testid="hiveext-canvas" role="img" aria-label="${esc(t("aria"))}"></svg>
      <ul class="hiveext-legend" aria-label="${esc(t("legend"))}">
        <li><svg class="hiveext-legend-glyph hiveext-bee-c0" viewBox="-16 -12 32 24" aria-hidden="true">${beeGlyph("queen")}</svg><span>${esc(t("queen"))} · ${esc(t("orchestrator"))} · 1</span></li>
        <li><svg class="hiveext-legend-glyph" viewBox="-16 -12 32 24" aria-hidden="true">${beeGlyph("bee")}</svg><span data-count="workers"></span></li>
        <li data-legend-role="larva" hidden><svg class="hiveext-legend-glyph" viewBox="-16 -12 32 24" aria-hidden="true">${larvaGlyph()}</svg><span data-count="larvae"></span></li>
        <li data-legend-role="drone" hidden><svg class="hiveext-legend-glyph hiveext-drone-glyph" viewBox="-16 -12 32 24" aria-hidden="true">${beeGlyph("drone")}</svg><span data-count="drones"></span></li>
        <li data-legend-role="peer" hidden><span class="hiveext-legend-peer" aria-hidden="true">→</span><span data-count="peer"></span></li>
        <li data-legend-role="folded" hidden><span class="hiveext-legend-peer" aria-hidden="true">▦</span><span data-count="folded"></span></li>
      </ul>
      <p class="hiveext-legend-note">${esc(t("colorNote"))}</p>
      <div class="hiveext-event" data-testid="hiveext-event"></div>
    </div>`;

  const svg = element.querySelector(".hiveext-canvas");
  const statusEl = element.querySelector(".hiveext-status");
  const eventEl = element.querySelector(".hiveext-event");
  const scrubber = element.querySelector(".hiveext-scrubber");
  const playBtn = element.querySelector("[data-testid='hiveext-play']");
  const prevBtn = element.querySelector("[data-testid='hiveext-prev']");
  const nextBtn = element.querySelector("[data-testid='hiveext-next']");
  const speedSel = element.querySelector(".hiveext-speed");
  const cameraSel = element.querySelector(".hiveext-camera");
  const jumpSel = element.querySelector(".hiveext-jump");
  const prevMilestoneBtn = element.querySelector("[data-testid='hiveext-prev-milestone']");
  const nextMilestoneBtn = element.querySelector("[data-testid='hiveext-next-milestone']");
  const zoomInBtn = element.querySelector("[data-testid='hiveext-zoom-in']");
  const zoomOutBtn = element.querySelector("[data-testid='hiveext-zoom-out']");
  for (const agent of model.agents) {
    const opt = document.createElement("option");
    opt.value = agent.id;
    opt.textContent = clip(`${agent.name}: ${agent.label}`, 28);
    jumpSel.appendChild(opt);
  }

  let cursor = 0;
  let playing = false;
  let speed = 1;
  let lastTick = 0;
  let carryBeats = 0;
  const milestones = milestoneBeats(model);
  let cameraMode = "fit";
  let zoom = 1;
  cameraSel.value = cameraMode;

  const nameOf = (id) => (id === ROOT_ID ? rootName : agentById.get(id)?.label ?? id);

  const glyphFor = (agent, hatched) => {
    if (!hatched) return larvaGlyph();
    if (agent.role === "drone") return beeGlyph("drone");
    return beeGlyph("bee");
  };

  const tp = (key, count) => {
    let category = "other";
    try {
      const locale = typeof coddy.i18n.locale === "function" ? coddy.i18n.locale() : "en";
      category = new Intl.PluralRules(locale).select(count);
    } catch {
      category = count === 1 ? "one" : "other";
    }
    return t(`${key}.${category}`, { count });
  };

  const datedTotal = model.agents.filter((a) => a.dated || a.role === "drone").length;

  function render() {
    const snap = snapshot(model, cursor);
    const currentBeat = cursor > 0 ? model.beats[cursor - 1] : undefined;
    const current = currentBeat ? currentBeat.event : undefined;
    const peerCount = snap.peerCount;
    const renderedVisible = new Set(snap.visible);
    // The legend counts who is on stage at this step, not the whole replay:
    // everyone starts as a larva, a larva leaves the count when it hatches
    // into a worker (or a drone), and peer mail counts only once it flew.
    const currentCounts = {
      workers: snap.workerCount, larvae: snap.larvaCount,
      drones: snap.droneCount, folded: snap.foldedCount,
    };
    const setCount = (key, text) => {
      const node = element.querySelector(`[data-count="${key}"]`);
      if (node) node.textContent = text;
    };
    setCount("workers", `${t("roleBee")} · ${currentCounts.workers}`);
    setCount("larvae", `${t("roleLarva")} · ${currentCounts.larvae}`);
    setCount("drones", `${t("roleDrone")} · ${currentCounts.drones}`);
    setCount("peer", peerCount > 0 ? tp("peerMessages", peerCount) : "");
    setCount("folded", currentCounts.folded > 0 ? `${t("folded")} · ${currentCounts.folded}` : "");
    for (const [role, shown] of [["larva", currentCounts.larvae > 0], ["drone", currentCounts.drones > 0], ["peer", peerCount > 0], ["folded", currentCounts.folded > 0]]) {
      const node = element.querySelector(`[data-legend-role="${role}"]`);
      if (node) node.hidden = !shown;
    }

    // Camera: fit = the whole fixed comb (queen, every live slot and the
    // done counter — fixed bounds, so the frame never jumps or clips an
    // edge cell, and zoom scales around the comb centre); follow = a
    // ~320-unit window centred between queen and the current event's
    // agent, clamped inside the layout.
    let rect = null;
    if (cameraMode === "follow" && current) {
      const ap = layout.agentPos.get(current.agentId);
      if (ap) {
        const w = Math.min(layout.width, 320 / Math.max(0.25, zoom));
        const h = Math.min(layout.height, (w * layout.height) / Math.max(1, layout.width));
        const cx = (layout.root.x + ap.x) / 2;
        const cy = (layout.root.y + ap.y) / 2;
        rect = {
          x: Math.max(0, Math.min(layout.width - w, cx - w / 2)),
          y: Math.max(0, Math.min(layout.height - h, cy - h / 2)),
          w, h,
        };
      }
    }
    if (!rect) {
      const safeZoom = Math.max(0.25, zoom);
      const w = layout.width / safeZoom;
      const h = layout.height / safeZoom;
      const cx = layout.center.x;
      const cy = layout.center.y;
      let rx = cx - w / 2;
      let ry = cy - h / 2;
      rx = w < layout.width ? Math.max(0, Math.min(layout.width - w, rx)) : (layout.width - w) / 2;
      ry = h < layout.height ? Math.max(0, Math.min(layout.height - h, ry)) : (layout.height - h) / 2;
      rect = {
        x: rx,
        y: ry,
        w,
        h,
      };
    }
    const inView = (p) =>
      p.x >= rect.x - layout.hexRadius && p.x <= rect.x + rect.w + layout.hexRadius &&
      p.y >= rect.y - layout.hexRadius && p.y <= rect.y + rect.h + layout.hexRadius;

    let cells = "";
    for (const agent of model.agents) {
      if (!renderedVisible.has(agent.id)) continue;
      const pos = layout.agentPos.get(agent.id);
      if (!pos || !inView(pos)) continue;
      const hatched = snap.hatched.has(agent.id);
      const done = snap.done.has(agent.id);
      const isLarva = !hatched;
      const isDrone = hatched && agent.role === "drone";
      const roleLabel = !hatched ? t("roleLarva") : isDrone ? t("roleDrone") : "";
      const titleLines = wrapTitle(agent.name, 11);
      const titleY = pos.y - layout.hexRadius * 0.55;
      const labelY = 5.4 * 1.5 + 4.6;
      cells += `<g class="hiveext-cell" data-agent="${esc(agent.id)}">
        <polygon class="hiveext-hex ${isLarva ? "is-larva" : ""} ${isDrone ? "is-drone" : ""} ${done ? "is-done" : ""}" points="${hexPoints(pos.x, pos.y, layout.hexRadius)}"/>
        <text class="hiveext-root-name" x="${pos.x}" y="${titleY}" text-anchor="middle">${titleLines
          .map((line, li) => `<tspan x="${pos.x}" dy="${li === 0 ? 0 : 8.4}">${esc(line)}</tspan>`)
          .join("")}</text>
        <g class="hiveext-bee hiveext-bee-c${agent.colorIndex % 8} ${done ? "is-done" : ""} ${isDrone ? "is-drone" : ""} ${isLarva ? "is-larva" : ""} ${agent.sessionId ? "is-openable" : ""}" data-testid="hiveext-bee-${esc(agent.id)}" transform="translate(${pos.x},${pos.y})" ${agent.sessionId ? `data-session="${esc(agent.sessionId)}"` : ""}>
          <title>${esc([agent.name, roleLabel, agent.title, t("openTranscript")].filter(Boolean).join(" · "))}</title>
          <g transform="translate(0,-4) scale(1.5)">${glyphFor(agent, hatched)}${agent.waiting && hatched && !done ? `<circle class="hiveext-bee-wait" cx="9.2" cy="-6.4" r="1.6"/>` : ""}</g>
          <text class="hiveext-bee-label ${isLarva ? "is-larva" : ""}" y="${labelY}" text-anchor="middle">${esc(clip(agent.label, 14))}</text>
          ${roleLabel ? `<text class="hiveext-bee-role-label" y="${labelY + 5.5}" text-anchor="middle">${esc(roleLabel)}</text>` : ""}
        </g>
      </g>`;
    }

    // Completed agents fold into the one permanent done-counter cell.
    if (snap.foldedCount > 0 && inView(layout.donePos)) {
      cells += `<g class="hiveext-done-cell" transform="translate(${layout.donePos.x},${layout.donePos.y})"><title>${esc(t("folded"))} · ${snap.foldedCount}</title><polygon class="hiveext-done-cell-hex" points="${hexPoints(0, 0, layout.hexRadius)}"/><text class="hiveext-done-count" x="0" y="1" text-anchor="middle">${snap.foldedCount}</text><text class="hiveext-done-label" x="0" y="12" text-anchor="middle">${esc(t("folded"))}</text></g>`;
    }

    let flight = "";
    const flightEnds = fromTo(current, renderedVisible);
    if (current && flightEnds) {
      const peer = current.kind === "message" && current.peer;
      const queued = peer && current.delivered === false;
      const arcClass = `hiveext-flight-arc${peer ? " hiveext-flight-arc-peer" : ""}${queued ? " hiveext-flight-arc-queued" : ""}`;
      const dotClass = `hiveext-flight-dot${peer ? " hiveext-flight-dot-peer" : ""}`;
      flight = `<g class="hiveext-flight" aria-hidden="true"><path class="${arcClass}" d="${flightPath(flightEnds.from, flightEnds.to, layout.center)}"/><path class="hiveext-flight-arrow${peer ? " hiveext-flight-arrow-peer" : ""}" data-flight-arrow="1" d="M -2.4 -1.5 L 2.2 0 L -2.4 1.5 Z"/><circle class="${dotClass}" data-flight-dot="1" r="2.2"/></g>`;
    }

    const rootDone = snap.done.size;
    const queenProgress =
      rootDone > 0 && datedTotal > 0
        ? `<polygon class="hiveext-hex-progress" points="${hexPoints(layout.root.x, layout.root.y, layout.hexRadius)}" stroke-dasharray="${(rootDone / datedTotal) * layout.hexPerimeter} ${layout.hexPerimeter}" stroke-dashoffset="${-layout.hexRadius * 4}"/>`
        : "";
    const queen = `<g class="hiveext-root" transform="translate(${layout.root.x},${layout.root.y})">
      <title>${esc(rootName)}</title>
      <g transform="translate(-3,-10) scale(1.9)">${beeGlyph("queen")}</g>
      <text class="hiveext-root-name" y="12" text-anchor="middle">${esc(t("queen"))}</text>
      <text class="hiveext-root-role" y="19.5" text-anchor="middle">${esc(t("orchestrator"))}</text>
      ${datedTotal > 0 ? `<text class="hiveext-root-count" y="27" text-anchor="middle">${esc(t("doneOf", { done: rootDone, total: datedTotal }))}</text>` : ""}
    </g>`;

    svg.setAttribute("viewBox", `${Math.round(rect.x)} ${Math.round(rect.y)} ${Math.round(rect.w)} ${Math.round(rect.h)}`);
    svg.innerHTML = `${cells}<polygon class="hiveext-hex hiveext-hex-root" points="${hexPoints(layout.root.x, layout.root.y, layout.hexRadius)}"/>${queenProgress}${flight}${queen}`;

    svg.querySelectorAll("[data-session]").forEach((node) => {
      node.addEventListener("click", () => {
        try {
          coddy.nav.openSession(node.getAttribute("data-session"));
        } catch {
          /* invalid id */
        }
      }, { signal: coddy.signal });
    });
    const atMs = current ? current.at : model.startMs;
    const elapsed = formatDuration(Math.max(0, Math.floor((atMs - model.startMs) / 1000)));
    const clock = new Date(atMs).toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const anyRunning = model.agents.some((a) => a.running);
    statusEl.innerHTML = `<span>${esc(t("eventOf", { current: snap.eventUpto, total: model.events.length }))} · ${esc(clock)} (+${esc(elapsed)})</span>${anyRunning ? `<span class="hiveext-live"><span class="hiveext-live-dot" aria-hidden="true"></span>${esc(t("live"))}</span>` : ""}`;

    if (!current) {
      eventEl.className = "hiveext-event is-empty";
      eventEl.innerHTML = "";
    } else {
      const agent =
        current.kind === "message"
          ? agentById.get(current.toId !== ROOT_ID ? current.toId : current.fromId)
          : agentById.get(current.agentId);
      let headline = "";
      let body = "";
      if (current.kind === "spawn") {
        headline = t("spawned", { agent: agent?.label ?? current.agentId });
        body = agent?.title ?? "";
      } else if (current.kind === "complete") {
        headline = t("completed", {
          agent: agent?.label ?? current.agentId,
          status: t(`status.${current.status}`) ,
        });
        body = agent?.title ?? "";
      } else {
        headline = `${nameOf(current.fromId)} → ${nameOf(current.toId)}${current.peer ? ` · ${t("peer")}` : ""}`;
        body = current.text;
      }
      eventEl.className = "hiveext-event";
      eventEl.innerHTML = `<div class="hiveext-event-head"><span class="hiveext-event-title">${esc(headline)}</span>${agent?.sessionId ? `<button type="button" class="hiveext-event-open">${esc(t("openTranscript"))}</button>` : ""}</div>${body ? `<p class="hiveext-event-text">${esc(body)}</p>` : ""}`;
      const openBtn = eventEl.querySelector(".hiveext-event-open");
      if (openBtn && agent?.sessionId) {
        openBtn.addEventListener("click", () => {
          try {
            coddy.nav.openSession(agent.sessionId);
          } catch {
            /* invalid id */
          }
        }, { signal: coddy.signal });
      }
    }

    if (document.activeElement !== scrubber) scrubber.value = String(cursor);
    scrubber.setAttribute("aria-valuetext", t("eventOf", { current: snap.eventUpto, total: model.events.length }));
    prevBtn.disabled = cursor <= 0;
    nextBtn.disabled = cursor >= total;
    if (prevMilestoneBtn) prevMilestoneBtn.disabled = !milestones.some((m) => m < cursor - 1);
    if (nextMilestoneBtn) nextMilestoneBtn.disabled = !milestones.some((m) => m >= cursor);
    playBtn.textContent = playing ? "⏸" : "▶";
    playBtn.setAttribute("aria-label", playing ? t("pause") : t("play"));
    playBtn.title = playing ? t("pause") : t("play");
    playBtn.setAttribute("aria-pressed", String(playing));

    // Restart the dot travel for a new flight event (spawn, message, complete).
    const fid = current && flightEnds ? `${current.kind}:${current.id}` : "";
    if (fid !== ctl.flightCtl.id) {
      ctl.flightCtl.id = fid;
      ctl.flightCtl.progress = 0;
      ctl.flightCtl.clearFlightTimer();
      if (fid && fromTo(current, renderedVisible)) {
        const startedAt = Date.now();
        ctl.flightCtl.setFlightTimer(() => {
          if (ctl.isDisposed()) return;
          const value = Math.min(1, (Date.now() - startedAt) / 900);
          ctl.flightCtl.progress = value;
          placeFlight(value);
          if (value >= 1) ctl.flightCtl.clearFlightTimer();
        }, 45);
      }
    }
    placeFlight(ctl.flightCtl.progress);
  }

  function placeFlight(progress) {
    const dot = svg.querySelector("[data-flight-dot]");
    const arrow = svg.querySelector("[data-flight-arrow]");
    // Recompute at the current cursor: the timer can fire after a later
    // render replaced the DOM, so `current`/`snap` from that render are stale.
    const snapNow = snapshot(model, cursor);
    const currentNow = cursor > 0 ? model.beats[cursor - 1].event : undefined;
    const ends = fromTo(currentNow, snapNow.visible);
    if (!dot || !ends) return;
    const control = controlPoint(ends.from, ends.to, layout.center);
    const eased = ease(progress);
    const point = quadraticPoint(ends.from, control, ends.to, eased);
    const ahead = quadraticPoint(ends.from, control, ends.to, Math.min(1, eased + 0.04));
    const angle = (Math.atan2(ahead.y - point.y, ahead.x - point.x) * 180) / Math.PI;
    dot.setAttribute("cx", String(point.x));
    dot.setAttribute("cy", String(point.y));
    if (arrow) {
      arrow.setAttribute("transform", `translate(${point.x},${point.y}) rotate(${angle})`);
    }
  }

  function fromTo(event, visible) {
    if (!event) return null;
    let from;
    let to;
    let fromAgentId = null;
    let toAgentId = null;
    if (event.kind === "spawn") {
      from = layout.root;
      toAgentId = event.agentId;
      to = layout.agentPos.get(event.agentId);
    } else if (event.kind === "complete") {
      fromAgentId = event.agentId;
      from = layout.agentPos.get(event.agentId);
      to = layout.root;
    } else if (event.kind === "message") {
      fromAgentId = event.fromId === ROOT_ID ? null : event.fromId;
      toAgentId = event.toId === ROOT_ID ? null : event.toId;
      from = event.fromId === ROOT_ID ? layout.root : layout.agentPos.get(event.fromId);
      to = event.toId === ROOT_ID ? layout.root : layout.agentPos.get(event.toId);
    } else {
      return null;
    }
    if (!from || !to) return null;
    // Never draw toward a cell that has not appeared at this step.
    if (visible) {
      if (fromAgentId && !visible.has(fromAgentId)) return null;
      if (toAgentId && !visible.has(toAgentId)) return null;
    }
    return { from, to };
  }

  function schedule() {
    ctl.cleanupTimers();
    if (!playing) return;
    if (cursor >= total) {
      playing = false;
      render();
      return;
    }
    lastTick = Date.now();
    ctl.setTimer(() => {
      if (ctl.isDisposed()) return;
      const now = Date.now();
      const whole = advanceBeats(total, now - lastTick, speed);
      carryBeats += (now - lastTick) / 1000 * beatsPerSecond(total, speed);
      const step = Math.max(1, Math.floor(carryBeats));
      carryBeats -= Math.floor(carryBeats);
      lastTick = now;
      cursor = Math.min(total, cursor + step);
      render();
      schedule();
    }, 90);
  }

  function seek(value) {
    playing = false;
    cursor = Math.max(0, Math.min(total, Math.round(value)));
    ctl.cleanupTimers();
    render();
  }

  element.querySelector("[data-testid='hiveext-restart']").addEventListener("click", () => {
    cursor = 0;
    playing = total > 0;
    render();
    schedule();
  }, { signal: coddy.signal });
  prevBtn.addEventListener("click", () => seek(cursor - 1), { signal: coddy.signal });
  nextBtn.addEventListener("click", () => seek(cursor + 1), { signal: coddy.signal });
  playBtn.addEventListener("click", () => {
    playing = !playing;
    if (playing && cursor >= total) cursor = 0;
    render();
    schedule();
  }, { signal: coddy.signal });
  scrubber.addEventListener("input", () => seek(Number(scrubber.value)), { signal: coddy.signal });
  speedSel.addEventListener("change", () => {
    speed = Number(speedSel.value) || 1;
    if (playing) schedule();
  }, { signal: coddy.signal });
  if (prevMilestoneBtn) prevMilestoneBtn.addEventListener("click", () => {
    const prev = [...milestones].reverse().find((m) => m < cursor - 1);
    seek(prev === undefined ? 0 : prev + 1);
  }, { signal: coddy.signal });
  if (nextMilestoneBtn) nextMilestoneBtn.addEventListener("click", () => {
    const next = milestones.find((m) => m >= cursor);
    if (next !== undefined) seek(next + 1);
  }, { signal: coddy.signal });
  if (cameraSel) cameraSel.addEventListener("change", () => {
    cameraMode = cameraSel.value === "follow" ? "follow" : "fit";
    render();
  }, { signal: coddy.signal });
  if (zoomInBtn) zoomInBtn.addEventListener("click", () => { zoom = Math.min(4, zoom * 1.25); render(); }, { signal: coddy.signal });
  if (zoomOutBtn) zoomOutBtn.addEventListener("click", () => { zoom = Math.max(0.25, zoom / 1.25); render(); }, { signal: coddy.signal });
  if (jumpSel) jumpSel.addEventListener("change", () => {
    const agent = agentById.get(jumpSel.value);
    if (agent) {
      cameraMode = "follow";
      if (cameraSel) cameraSel.value = "follow";
      const target = Math.max(agent.slotBeat ?? 0, agent.spawnBeat !== null ? agent.spawnBeat + 1 : cursor);
      seek(Math.max(cursor, target));
    }
  }, { signal: coddy.signal });

  render();
  if (!reduced && total > 0) {
    playing = true;
    render();
    schedule();
  }
}

// Pure model exports for the repository tests (test/examples.test.ts);
// harmless in the browser.
export { buildModel, layoutHive, snapshot, isDroneTask, isPlannedTask };
export { HIVE_LIVE_CAPACITY, HIVE_DONE_CELL, HIVE_SLOT_CELLS, HIVE_FOLD_GRACE_BEATS, HIVE_REVEAL_LOOKAHEAD_BEATS };
