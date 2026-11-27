/**
 * Design-review fixtures.
 *
 * They are never loaded by default: every page starts from the real (empty)
 * state. Set `VITE_DEMO_FIXTURES=true` in a local .env only to review the layout
 * with sample rows. Every value is invented and must never be cited as product
 * data or a measurement.
 */
export const demoFixturesEnabled = import.meta.env.VITE_DEMO_FIXTURES === "true";

export { demoCues, demoJobs, demoProjects, demoTestRuns } from "./demoData";
