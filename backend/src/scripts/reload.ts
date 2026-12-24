// Tells a running app to pick up new files. Nothing to do when it is not running.
export async function reloadRunningApp(): Promise<void> {
  const port = Number(process.env.PORT ?? 3001);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/reload`, {
      method: "POST",
      signal: AbortSignal.timeout(5_000),
    });
    if (res.ok) console.log("The running app has the new data.");
  } catch {
    console.log("Start the app with npm run dev to use the new data.");
  }
}
