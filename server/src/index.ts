import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import { defineRoom, defineServer } from "colyseus";
import { DungeonRoom } from "./rooms/DungeonRoom";
import { VillageRoom } from "./rooms/VillageRoom";
import { mountAccountRoutes } from "./accounts";

const port = Number(process.env.PORT ?? 2567);
const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(here, "../../client/dist");

const server = defineServer({
  greet: false,
  rooms: { dungeon: defineRoom(DungeonRoom), village: defineRoom(VillageRoom) },
  express: (app) => {
    // En production, le serveur sert aussi le client compilé (un seul port à ouvrir).
    if (fs.existsSync(clientDist)) app.use(express.static(clientDist));
    app.get("/health", (_req, res) => { res.json({ ok: true }); });
    mountAccountRoutes(app);
  },
});

server.listen(port).then(() => {
  console.log(`⚔  Cœur du Donjon — serveur sur http://localhost:${port}`);
});
