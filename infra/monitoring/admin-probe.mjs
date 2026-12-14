// Run from a scheduler outside the monitored API. No admin credential is needed.
import { pathToFileURL } from "node:url";

const hosts = {
  test: "https://api-staging.spottr.ro",
  live: "https://api.spottr.ro",
};

export async function probe(environment, destination, request = fetch) {
  if (!Object.hasOwn(hosts, environment)) throw Error("unknown environment");
  const receiver = new URL(destination);
  if (
    receiver.protocol !== "https:" ||
    receiver.username ||
    receiver.password ||
    receiver.host === new URL(hosts[environment]).host
  )
    throw Error("independent HTTPS receiver required");
  let up = false;
  try {
    const reply = await request(hosts[environment] + "/health", {
      signal: AbortSignal.timeout(5000),
      redirect: "error",
      cache: "no-store",
    });
    if (reply.ok) {
      const body = await reply.json();
      up =
        body.status === "healthy" &&
        Math.abs(Date.now() - Date.parse(body.time)) < 120000;
    }
  } catch {
    // Network failures are also outages.
  }
  // The receiving service can alarm on both a failed probe and a missing heartbeat.
  const ack = await request(receiver, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      service: "spottr-api",
      environment,
      up,
      at: new Date().toISOString(),
    }),
  });
  if (!ack.ok) throw Error("signal rejected");
  return up;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    if (
      !(await probe(
        process.env.SPOTTR_PROBE_ENV,
        process.env.SPOTTR_PROBE_RECEIVER,
      ))
    )
      process.exitCode = 1;
  } catch {
    console.error("Probe configuration or signal delivery failed");
    process.exitCode = 2;
  }
}
