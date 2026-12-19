/** Pure helpers for assembling a recording from AudioWorklet blocks. */

/** Join blocks (one array per channel each) into `channels` arrays; mono blocks fill every channel. */
export function concatBlocks(blocks: readonly (readonly Float32Array[])[], channels: number): Float32Array<ArrayBuffer>[] {
  const length = blocks.reduce((sum, block) => sum + (block[0]?.length ?? 0), 0);
  return Array.from({ length: channels }, (_, channel) => {
    const joined = new Float32Array(length);
    let offset = 0;
    for (const block of blocks) {
      const data = block[channel] ?? block[0];
      if (!data) continue;
      joined.set(data, offset);
      offset += data.length;
    }
    return joined;
  });
}

/** Below this level a sample counts as silence. */
export const SILENCE = 1e-4;

/** Drop leading samples that are silent in every channel, at most `maxSamples` of them, so a quiet intro survives. */
export function trimLeadingSilence(channels: readonly Float32Array<ArrayBuffer>[], maxSamples: number): Float32Array<ArrayBuffer>[] {
  const limit = Math.min(channels[0]?.length ?? 0, maxSamples);
  let start = 0;
  while (start < limit && channels.every((channel) => Math.abs(channel[start]) < SILENCE)) start++;
  return channels.map((channel) => channel.slice(start));
}
