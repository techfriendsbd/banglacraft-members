export async function register() {
  if (process.env.NEXT_RUNTIME==="nodejs") {
    const { startMembershipJobs } = await import("./lib/membership-dues-jobs");
    startMembershipJobs();
  }
}
