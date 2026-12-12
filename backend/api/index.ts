import { createApp } from "../src/app.js";
import { pool } from "../src/db/pool.js";

const app = createApp(pool);
export default app;

