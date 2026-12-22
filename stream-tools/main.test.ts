import { test, expect } from "vitest";
import { activate } from "../test/runtime";

test("stream-tools activates with its shipped manifest", async () => {
  await activate("stream-tools");
});

test("the stream example transforms semantic deltas without parsing raw SSE", async () => {
  const runtime = await activate("stream-tools");
  const transformed = runtime.incoming.process({
    sessionId: "s1",
    transport: "post",
    event: "response.output_text.delta",
    id: "1",
    data: '{"delta":"hello"}',
  });
  expect(JSON.parse(transformed)).toEqual({ delta: "HELLO" });
});
