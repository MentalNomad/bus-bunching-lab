// Replay saved v1/v2 lessons and experiment copies using the original runtime.
// This tool reads only the five named modules from the pinned Git revision.
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const revision = 'f75b0666f4e4955bd69607e9a12aa5ddda5cf823';
const [input, at] = process.argv.slice(2);
if (!input) throw Error('Usage: node tools/replay-archived.mjs saved.json [simulation-seconds]');
const raw = await readFile(input, 'utf8');
const data = JSON.parse(raw);
const copy = Array.isArray(data.commands);
const seconds = at === undefined ? (copy ? data.time : 3600) : Number(at);
if (!Number.isFinite(seconds) || seconds < 0 || seconds > 604800)
  throw Error('Replay time must be between 0 and 604800 seconds.');
const repo = fileURLToPath(new URL('../', import.meta.url)).replace(/[\\/]$/, '');
const scratch = await mkdtemp(join(tmpdir(), 'bus-history-'));
try {
  await writeFile(join(scratch, 'package.json'), '{"type":"module"}');
  for (const name of [
    'engine',
    'experiment',
    'scenario-format',
    'service-plan',
    'dispatch-rules',
  ]) {
    const source = execFileSync('git', [
      '-c',
      'safe.directory=' + repo.replaceAll('\\', '/'),
      '-C',
      repo,
      'show',
      revision + ':dist/' + name + '.js',
    ]);
    await writeFile(join(scratch, name + '.js'), source);
  }
  const { Experiment } = await import(pathToFileURL(join(scratch, 'experiment.js')));
  const { parseScenario } = await import(pathToFileURL(join(scratch, 'scenario-format.js')));
  let experiment;
  if (copy) experiment = Experiment.restore(data);
  else {
    const definition = parseScenario(raw);
    experiment = new Experiment(definition.config, definition.id, definition);
  }
  if (seconds < experiment.sim.time) experiment.seek(seconds);
  else experiment.advanceTo(seconds);
  console.log(
    JSON.stringify(
      {
        revision,
        summary: experiment.sim.summary(),
        completedPassengers: experiment.sim.completedPassengers,
      },
      null,
      2,
    ),
  );
} finally {
  await rm(scratch, { recursive: true, force: true });
}
