export async function register() {
  if (process.env.NEXT_RUNTIME==="nodejs" && process.env.MEMBERSHIP_DUES_AUTOMATION==="1") {
    const { startDuesJobs } = await import("./lib/membership-dues-jobs");
    startDuesJobs();
  }
}
