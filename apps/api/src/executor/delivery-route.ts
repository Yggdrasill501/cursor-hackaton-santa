import {
  VIEWER_KEY_HEADER,
  type DeliveryReveal,
  type Token,
} from "@repo/contract";
import { db } from "@repo/db";
import type { FastifyInstance } from "fastify";
import { requireKey } from "../auth";
import { detokenize, reveal } from "../vault";
import { buildPlace } from "./place";

/**
 * What's under the tree: the detokenised card and the real last hop, computed on every read and
 * never stored. Viewer key only; writes nothing and logs nothing about the body.
 */
export function registerDelivery(app: FastifyInstance): void {
  app.get(
    "/requests/:id/delivery",
    { preHandler: requireKey(VIEWER_KEY_HEADER, "VIEWER_SECRET") },
    async (req, reply) => {
      const raw = (req.params as { id: string }).id;
      const id = /^\d+$/.test(raw) ? Number(raw) : NaN;
      if (!Number.isSafeInteger(id) || id < 1) {
        return reply.code(400).send({ error: "id must be a positive integer" });
      }
      const request = await db
        .selectFrom("requests")
        .leftJoin("items", "items.id", "requests.item_id")
        .select([
          "requests.status",
          "requests.zone",
          "requests.address_token",
          "requests.city_token",
          "items.name as item_name",
        ])
        .where("requests.id", "=", id)
        .executeTakeFirst();
      if (!request) return reply.code(404).send({ error: "not found" });
      if (request.status !== "delivered") {
        return reply.code(409).send({ error: "not delivered" });
      }

      const cardTask = await db
        .selectFrom("tasks")
        .select(["status", "output"])
        .where("request_id", "=", id)
        .where("lane", "=", "card")
        .executeTakeFirst();
      const card =
        cardTask?.status === "done"
          ? ((cardTask.output as { text_with_tokens?: string } | null)
              ?.text_with_tokens ?? null)
          : null;

      const placeTokens = [request.address_token, request.city_token].filter(
        (t): t is Token => t !== null,
      );
      const values = await reveal(db, placeTokens);
      const at = (t: string | null) =>
        t ? (values[t as Token] ?? null) : null;

      const body: DeliveryReveal = {
        request_id: id,
        item_name: request.item_name ?? "",
        card_text: card ? await detokenize(db, card) : null,
        place: buildPlace(
          at(request.address_token),
          at(request.city_token),
          request.zone,
        ),
      };
      return reply.header("cache-control", "no-store").send(body);
    },
  );
}
