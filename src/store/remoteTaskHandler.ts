// Handles task-creation requests from paired phones. The remote HTTP server
// (main process) forwards them here so we can run the renderer's normal
// createTask orchestration — the same path the desktop "New Task" dialog uses —
// and reply with the resulting task id. See electron/ipc/register.ts for the
// main-side bridge.

import { store } from './core';
import { createTask } from './tasks';
import { invoke } from '../lib/ipc';
import { IPC } from '../../electron/ipc/channels';

interface RendererRequest {
  reqId: string;
}

interface CreateTaskRequest extends RendererRequest {
  // Mobile passes projectId directly; lmux passes `project` (id or name) or
  // infers it from the caller pane's `fromTaskId`.
  projectId?: string;
  project?: string;
  fromTaskId?: string;
  name: string;
  prompt: string;
  agent?: string; // lmux: agent id or name; default = last/first used
  base?: string; // lmux: base branch; default = project default / main
}

/** Resolve which project a create-task request targets (mobile or lmux). */
function resolveProjectId(req: CreateTaskRequest): string | undefined {
  if (req.projectId) return req.projectId;
  if (req.project) {
    const wanted = req.project;
    const p = store.projects.find(
      (proj) => proj.id === wanted || proj.name.toLowerCase() === wanted.toLowerCase(),
    );
    if (p) return p.id;
  }
  if (req.fromTaskId) return store.tasks[req.fromTaskId]?.projectId;
  if (store.projects.length === 1) return store.projects[0].id;
  return undefined;
}

function reply(reqId: string, ok: boolean, data?: unknown, error?: string): void {
  // Fire-and-forget: main resolves/rejects the pending HTTP response by reqId.
  invoke(IPC.Remote_RendererReply, { reqId, ok, data, error }).catch(() => {});
}

function handleGetProjects(req: RendererRequest): void {
  reply(
    req.reqId,
    true,
    store.projects.map((p) => ({ id: p.id, name: p.name })),
  );
}

async function handleCreateTask(req: CreateTaskRequest): Promise<void> {
  try {
    const projectId = resolveProjectId(req);
    if (!projectId) throw new Error('no project (pass --project)');
    const project = store.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found');

    // Agent: explicit (by id or name) for lmux, else the last one used / first
    // available (mirrors the New Task dialog's initial selection).
    const wantedAgent = req.agent;
    const agentDef = wantedAgent
      ? store.availableAgents.find(
          (a) => a.id === wantedAgent || a.name.toLowerCase() === wantedAgent.toLowerCase(),
        )
      : (store.availableAgents.find((a) => a.id === store.lastAgentId) ?? store.availableAgents[0]);
    if (!agentDef) {
      throw new Error(wantedAgent ? `Unknown agent: ${wantedAgent}` : 'No agent configured');
    }

    // Non-git projects can't use worktree isolation; fall back to working
    // directly in the project folder.
    const isGit = project.isGitRepo !== false;
    let baseBranch = req.base ?? '';
    let symlinkDirs: string[] = [];
    if (isGit) {
      if (!baseBranch) {
        baseBranch =
          project.defaultBaseBranch ??
          (await invoke<string>(IPC.GetMainBranch, { projectRoot: project.path }));
      }
      // Match the desktop New Task default: symlink all gitignored dirs (e.g.
      // node_modules) into the worktree so the agent has a working environment.
      symlinkDirs = await invoke<string[]>(IPC.GetGitignoredDirs, { projectRoot: project.path });
    }

    const taskId = await createTask({
      name: req.name,
      agentDef,
      projectId,
      gitIsolation: isGit ? 'worktree' : 'none',
      baseBranch,
      symlinkDirs,
      initialPrompt: req.prompt,
    });
    const agentId = store.tasks[taskId]?.selectedAgentId ?? store.tasks[taskId]?.agentIds[0];
    reply(req.reqId, true, { taskId, agentId });
  } catch (err) {
    reply(req.reqId, false, undefined, err instanceof Error ? err.message : String(err));
  }
}

/** Subscribe to mobile task-creation requests. Returns an unsubscribe fn. */
export function startRemoteTaskHandlers(): () => void {
  const offProjects = window.electron.ipcRenderer.on(
    IPC.Remote_GetProjectsRequest,
    (data: unknown) => {
      if (data && typeof data === 'object') handleGetProjects(data as RendererRequest);
    },
  );
  const offCreate = window.electron.ipcRenderer.on(
    IPC.Remote_CreateTaskRequest,
    (data: unknown) => {
      if (data && typeof data === 'object') void handleCreateTask(data as CreateTaskRequest);
    },
  );
  return () => {
    offProjects();
    offCreate();
  };
}
