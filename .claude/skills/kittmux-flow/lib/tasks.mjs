// agent-kit de71417a87c486e1eaa60075156522cc7306767d lib/tasks.mjs (a copy: don't edit it, run scripts/sync-engine.mjs)
// Reads the tasks of an OpenSpec change, so the engine can repeat per-task phases and show test exceptions at a gate.
import { WorkflowError } from './workflow.mjs';

// "- [ ] 2.1 Text", where a box holding only x (any case, any spacing) is done, as OpenSpec reads it.
const TASK = /^\s*[-*]\s+\[([^\]]*)\]\s+(\d+(?:\.\d+)*)\s+(.*?)\s*$/;
// "(test: none — reason)" at the end of the text; the reason may also follow "-" or ":".
const EXCEPTION = /\s*\(test:\s*(after|none)\s*(?:[—:-]\s*(.*?))?\s*\)$/;
// Anything else that looks like one is a typo, not part of the task's text.
const LOOKS_LIKE_EXCEPTION = /\(\s*test\s*:[^)]*\)$/i;

/**
 * Returns each task of tasks.md: { id, text, done, test, reason }. `test` is the task's own exception
 * ("after" or "none") or the flow's `tests`; `reason` is null without an exception.
 * Throws a WorkflowError naming every task whose exception has no reason.
 */
export function readTasks(markdown, wf) {
  const tasks = [];
  const errors = [];
  for (const line of markdown.split(/\r?\n/)) {
    const m = TASK.exec(line);
    if (!m) continue;
    const [, box, id, rest] = m;
    const exception = EXCEPTION.exec(rest);
    if (!exception && LOOKS_LIKE_EXCEPTION.test(rest)) {
      errors.push(`task ${id}: write the exception as "(test: after — <reason>)" or "(test: none — <reason>)"`);
    }
    const reason = exception?.[2]?.trim() || null;
    if (exception && !reason) errors.push(`task ${id}: "test: ${exception[1]}" needs a reason, like "(test: ${exception[1]} — refactor, no behaviour change)"`);
    tasks.push({
      id,
      text: exception ? rest.slice(0, exception.index).trim() : rest,
      done: /^\s*[xX]\s*$/.test(box),
      test: exception ? exception[1] : wf.tests,
      reason,
    });
  }
  if (errors.length) throw new WorkflowError(errors);
  return tasks;
}
