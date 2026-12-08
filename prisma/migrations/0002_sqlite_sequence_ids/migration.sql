-- SQLite autoincrements only an INTEGER PRIMARY KEY.
BEGIN;

CREATE TABLE "new_DailyActive" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "day" DATETIME NOT NULL,
    "actor" TEXT NOT NULL
);
INSERT INTO "new_DailyActive" ("actor", "day", "id") SELECT "actor", "day", "id" FROM "DailyActive";
DROP TABLE "DailyActive";
ALTER TABLE "new_DailyActive" RENAME TO "DailyActive";
CREATE UNIQUE INDEX "DailyActive_day_actor_key" ON "DailyActive"("day", "actor");
CREATE TABLE "new_DesignEvent" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "designId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "eventId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_DesignEvent" ("actorId", "createdAt", "designId", "eventId", "id", "kind", "payload") SELECT "actorId", "createdAt", "designId", "eventId", "id", "kind", "payload" FROM "DesignEvent";
DROP TABLE "DesignEvent";
ALTER TABLE "new_DesignEvent" RENAME TO "DesignEvent";
CREATE INDEX "DesignEvent_designId_id_idx" ON "DesignEvent"("designId", "id" DESC);
CREATE UNIQUE INDEX "DesignEvent_designId_eventId_key" ON "DesignEvent"("designId", "eventId");
CREATE TABLE "new_TrafficStat" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "day" DATETIME NOT NULL,
    "route" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "status" INTEGER NOT NULL,
    "hits" INTEGER NOT NULL DEFAULT 0
);
INSERT INTO "new_TrafficStat" ("day", "hits", "id", "method", "route", "status") SELECT "day", "hits", "id", "method", "route", "status" FROM "TrafficStat";
DROP TABLE "TrafficStat";
ALTER TABLE "new_TrafficStat" RENAME TO "TrafficStat";
CREATE INDEX "TrafficStat_day_idx" ON "TrafficStat"("day");
CREATE UNIQUE INDEX "TrafficStat_day_route_method_status_key" ON "TrafficStat"("day", "route", "method", "status");

COMMIT;
