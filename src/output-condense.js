/**
 * Condenses long command output for the model, without a model: build and
 * test logs are mostly progress lines ("> Task :app:compileDebugKotlin"),
 * while what matters is the errors, the failing tests and the summary at the
 * end. Short output is returned unchanged.
 */

/** Below this size the output is kept as it is. */
const CONDENSE_FROM_CHARS = 3_000;
const HEAD_LINES = 5;
const TAIL_LINES = 25;
const CONTEXT_AFTER = 3;
const MAX_STACK_FRAMES = 6;

/** Progress and boilerplate lines of common tools (Gradle, Maven, npm, pip, cargo, go, pytest). */
const NOISE = [
  /^> Task :\S+( (UP-TO-DATE|NO-SOURCE|FROM-CACHE|SKIPPED))?$/u,
  /^> Configure project/u,
  /^(Picked up JAVA_TOOL_OPTIONS|Consider enabling configuration cache|\[Incubating\] Problems report|Starting a Gradle Daemon|Daemon will be stopped|To honour the JVM settings)/u,
  /^\d+ actionable tasks?:/u,
  /^(Download(ing|ed)|Downloading from|Progress \()/iu,
  /^\s*(Compiling|Checking|Fresh|Finished dev) \S+ v[\d.]/u,
  /^npm (notice|WARN deprecated)/u,
  /^(Collecting|Requirement already satisfied|Using cached) /u,
  /^\s*\[INFO\]\s*(Download|---|$)/u,
  /^WARNING: (A terminally deprecated method|sun\.misc\.Unsafe|Please consider reporting)/u,
  /^[.sFxE]+\s*(\[\s*\d+%\])?$/u,
];

/** Lines worth keeping wherever they are. */
const IMPORTANT = /\b(error|errors|fail(ed|ure|ures)?|exception|assert(ion)?|expected|cannot|unresolved|undefined|not found|panic|traceback|denied|timed? ?out)\b|^e: |^E\s|^FAIL|^\s*\d+ (passed|failed)|BUILD (SUCCESSFUL|FAILED)|tests? completed/iu;

const STACK_FRAME = /^\s+at |^\s+File "|^\s+\.\.\. \d+ more/u;

/**
 * Returns the output itself when short, otherwise the first lines, every
 * important line with a little context (stack traces shortened), and the
 * last lines, with a note saying how much was left out.
 */
export function condenseOutput(text, { root } = {}) {
  // Paths inside the project are shown relative to it: compiler errors repeat the absolute path on every line.
  let output = String(text ?? '');
  for (const prefix of root ? [`file://${root}/`, `${root}/`] : []) output = output.split(prefix).join('');
  if (output.length < CONDENSE_FROM_CHARS) return output;
  const lines = output.split('\n');
  const keep = new Set();
  // The first real lines (not progress) and the last lines frame the output.
  for (let i = 0, kept = 0; i < lines.length && kept < HEAD_LINES; i += 1) {
    if (NOISE.some((pattern) => pattern.test(lines[i].trim())) || !lines[i].trim()) continue;
    keep.add(i);
    kept += 1;
  }
  for (let i = lines.length - 1, kept = 0; i >= 0 && kept < TAIL_LINES; i -= 1) {
    if (NOISE.some((pattern) => pattern.test(lines[i].trim())) || !lines[i].trim() || STACK_FRAME.test(lines[i])) continue;
    keep.add(i);
    kept += 1;
  }
  let frames = 0;
  lines.forEach((line, index) => {
    if (NOISE.some((pattern) => pattern.test(line.trim()))) return;
    if (STACK_FRAME.test(line)) {
      // Keep the first frames of each trace: the top says where it broke.
      if (frames < MAX_STACK_FRAMES) keep.add(index);
      frames += 1;
      return;
    }
    frames = 0;
    if (IMPORTANT.test(line)) {
      for (let j = index; j <= Math.min(lines.length - 1, index + CONTEXT_AFTER); j += 1) {
        if (!NOISE.some((pattern) => pattern.test(lines[j].trim())) && !(STACK_FRAME.test(lines[j]) && j > index + 1)) keep.add(j);
      }
    }
  });
  const kept = [...keep].sort((a, b) => a - b);
  const result = [];
  let previous = -1;
  for (const index of kept) {
    if (index > previous + 1) result.push(`[... ${index - previous - 1} line(s) omitted ...]`);
    result.push(lines[index]);
    previous = index;
  }
  if (previous < lines.length - 1) result.push(`[... ${lines.length - 1 - previous} line(s) omitted ...]`);
  const condensed = result.join('\n');
  if (condensed.length >= output.length * 0.9) return output;
  return `[output condensed: ${kept.length} of ${lines.length} lines kept (errors, failures, the start and the end); progress lines left out]\n${condensed}`;
}
