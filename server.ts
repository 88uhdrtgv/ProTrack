import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database("production.db");

// Initialize database
db.exec(`
  CREATE TABLE IF NOT EXISTS production_rows (
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    partCode TEXT NOT NULL,
    received INTEGER NOT NULL,
    paint TEXT NOT NULL,
    laser TEXT NOT NULL,
    cqa TEXT NOT NULL,
    done INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Routes
  app.get("/api/rows", (req, res) => {
    const rows = db.prepare("SELECT * FROM production_rows ORDER BY created_at DESC").all();
    // Parse JSON fields
    const parsedRows = rows.map((row: any) => ({
      ...row,
      paint: JSON.parse(row.paint),
      laser: JSON.parse(row.laser),
      cqa: JSON.parse(row.cqa)
    }));
    res.json(parsedRows);
  });

  app.post("/api/rows", (req, res) => {
    const { id, date, partCode, received, paint, laser, cqa, done } = req.body;
    try {
      db.prepare(`
        INSERT INTO production_rows (id, date, partCode, received, paint, laser, cqa, done)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, date, partCode, received, JSON.stringify(paint), JSON.stringify(laser), JSON.stringify(cqa), done);
      res.status(201).json({ status: "ok" });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put("/api/rows/:id", (req, res) => {
    const { id } = req.params;
    const { paint, laser, cqa, done } = req.body;
    try {
      db.prepare(`
        UPDATE production_rows 
        SET paint = ?, laser = ?, cqa = ?, done = ?
        WHERE id = ?
      `).run(JSON.stringify(paint), JSON.stringify(laser), JSON.stringify(cqa), done, id);
      res.json({ status: "ok" });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete("/api/rows/:id", (req, res) => {
    const { id } = req.params;
    try {
      db.prepare("DELETE FROM production_rows WHERE id = ?").run(id);
      res.json({ status: "ok" });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/reset", (req, res) => {
    try {
      db.prepare("DELETE FROM production_rows").run();
      res.json({ status: "ok" });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
