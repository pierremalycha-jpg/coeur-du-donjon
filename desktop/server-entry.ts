// Serveur du jeu embarqué dans l'appli Windows : même salle que server/src/index.ts,
// mais le port et le dossier du client sont choisis par l'appli.
import fs from "node:fs";
import express from "express";
import { defineRoom, defineServer } from "colyseus";
import { DungeonRoom } from "../server/src/rooms/DungeonRoom";
import { ArenaRoom } from "../server/src/rooms/ArenaRoom";

export async function startServer(port: number, clientDist: string) {
  const server = defineServer({
    greet: false,
    rooms: { dungeon: defineRoom(DungeonRoom), arena: defineRoom(ArenaRoom) },
    express: (app) => {
      if (fs.existsSync(clientDist)) app.use(express.static(clientDist));
      app.get("/health", (_req, res) => { res.json({ ok: true, app: "coeur-du-donjon" }); });
    },
  });
  await server.listen(port);
  return server;
}
