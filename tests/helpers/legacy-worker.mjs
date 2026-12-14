// Test-only access to seed Durable Object rows without going through current writers.
import worker, { JijiBridge as Bridge } from "../../work/cloud-build/worker.js";
export default worker;
export class JijiBridge extends Bridge {
  constructor(state, env) {
    super(state, env);
    this.fixtureState = state;
  }
  async fetch(req) {
    if (new URL(req.url).pathname === "/__fixture") {
      for (const [key, value] of Object.entries(await req.json()))
        await this.fixtureState.storage.put(key, value);
      return Response.json({ ok: true });
    }
    return super.fetch(req);
  }
}
