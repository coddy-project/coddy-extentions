import { readFileSync } from "node:fs";

export async function invoke(url) {
  const { instance } = await WebAssembly.instantiate(readFileSync(url), {
    coddy: {
      host_call() {
        throw new Error("Unexpected host call");
      },
    },
  });
  const { coddy_invoke, memory } = instance.exports;
  // ABI 1 packs the byte length above the 32-bit pointer.
  const result = coddy_invoke(0, 0);
  const bytes = Buffer.from(
    memory.buffer,
    Number(result & 0xffffffffn),
    Number(result >> 32n),
  );
  return JSON.parse(bytes.toString());
}
