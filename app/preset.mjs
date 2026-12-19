import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const inject = ['agentPresets', 'agents'];

const PRESET = 'jianming';
const PACKAGE = '@local/dsh-jianming-agent-preset';

export async function apply(ctx) {
  const runtime = createRequire(process.argv[1]);
  const { loadOverlayPatches } = await import(pathToFileURL(runtime.resolve('@deepseek-ai/dsh-app-boot')));
  const home = resolve(process.env.DSH_HOME || join(homedir(), '.dsh'));
  const packageDir = join(home, 'profiles', 'web', 'node_modules', PACKAGE);
  const installed = createRequire(join(packageDir, 'package.json'));
  const bundle = installed('./package.json').dsh.bundle;
  const layers = loadOverlayPatches('Along', join(packageDir, bundle.patch));
  const preset = layers.flatMap(layer => layer.insert ?? []).find(row => row.config?.id === PRESET)?.config;
  if (!preset) throw new Error('Along: the installed dsh bundle has no jianming preset');

  // Only reuse the installed persona.
  const plugins = preset.plugins.filter(plugin => plugin.id === 'persona');
  const unregister = await ctx.agentPresets.register({...preset, plugins});
  ctx.effect(() => unregister, 'along.jianming');
  ctx.on('agent/created', ({agent, source}) => {
    if (source === 'startup') return ctx.agentPresets.select(agent, PRESET);
  }, {global: true});
  ctx.provide('alongJianming', {preset: PRESET});
}
