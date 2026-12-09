import {
  INTAKE_KEY_HEADER,
  isTokenType,
  type EventRow,
  type IntakeEntity,
  type IntakeRequest,
  type IntakeResponse,
  type RequestAttrs,
} from "@repo/contract";
import { db, jsonb, zoneForCity, FALLBACK_ZONE } from "@repo/db";
import type { FastifyInstance } from "fastify";
import { requireKey } from "../auth";
import { writeEvent } from "../events";
import { shipEvent } from "../observability";
import { anonymize, lockVault, realValueChecker } from "../vault";

type Parsed = { ok: true; value: IntakeRequest } | { ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Validates the shape. Errors name the field and never echo its value. */
export function parseIntake(body: unknown): Parsed {
  const fail = (error: string): Parsed => ({ ok: false, error });
  if (!isObject(body)) return fail("body must be a JSON object");
  const { source, text, entities, attrs, capture } = body;

  if (source !== "drone" && source !== "traffic") {
    return fail('source must be "drone" or "traffic"');
  }
  if (typeof text !== "string" || !text.trim()) {
    return fail("text must be a non-empty string");
  }
  if (!Array.isArray(entities)) return fail("entities must be an array");
  const parsedEntities: IntakeEntity[] = [];
  for (const [i, e] of entities.entries()) {
    if (!isObject(e)) return fail(`entities[${i}] must be an object`);
    if (typeof e.text !== "string" || !e.text.trim()) {
      return fail(`entities[${i}].text must be a non-empty string`);
    }
    if (typeof e.type !== "string" || !isTokenType(e.type)) {
      return fail(`entities[${i}].type must be a token type`);
    }
    if (!Number.isInteger(e.start) || !Number.isInteger(e.end)) {
      return fail(`entities[${i}].start and .end must be integers`);
    }
    parsedEntities.push({
      text: e.text,
      type: e.type,
      start: e.start as number,
      end: e.end as number,
    });
  }

  let parsedAttrs: RequestAttrs | undefined;
  if (attrs !== undefined) {
    if (!isObject(attrs)) return fail("attrs must be an object");
    parsedAttrs = {};
    for (const key of ["age_band", "wish"] as const) {
      const v = attrs[key];
      if (v === undefined || v === null) continue;
      if (typeof v !== "string") return fail(`attrs.${key} must be a string`);
      parsedAttrs[key] = v;
    }
  }

  let parsedCapture: IntakeRequest["capture"];
  if (capture !== undefined) {
    if (
      !isObject(capture) ||
      typeof capture.audio_seconds !== "number" ||
      typeof capture.frames !== "number" ||
      typeof capture.raw_deleted !== "boolean"
    ) {
      return fail(
        "capture must be { audio_seconds: number, frames: number, raw_deleted: boolean }",
      );
    }
    parsedCapture = {
      audio_seconds: capture.audio_seconds,
      frames: capture.frames,
      raw_deleted: capture.raw_deleted,
    };
  }

  return {
    ok: true,
    value: {
      source,
      text,
      entities: parsedEntities,
      attrs: parsedAttrs,
      capture: parsedCapture,
    },
  };
}

/** Tokenises the letter and writes the request and its "Blind" events in one transaction. */
export async function intake(body: IntakeRequest): Promise<IntakeResponse> {
  const written: EventRow[] = [];
  const response = await db.transaction().execute(async (trx) => {
    await lockVault(trx);
    const anon = await anonymize(trx, body.text, body.entities);
    const subject = anon.first.CHILD;
    if (!subject) throw new IntakeError("entities must include a CHILD");

    // Free-text attrs are not anonymised: drop any that holds a vault real value (this letter's
    // new ones included), so "a bike like Peter's" never lands in a shared row.
    const check = await realValueChecker(trx);
    const attrs: RequestAttrs = {};
    for (const [key, value] of Object.entries(body.attrs ?? {}) as [
      keyof RequestAttrs,
      string | undefined,
    ][]) {
      if (typeof value === "string" && !check(value)) attrs[key] = value;
    }

    const request = await trx
      .insertInto("requests")
      .values({
        source: body.source,
        subject_token: subject,
        city_token: anon.first.CITY ?? null,
        address_token: anon.first.ADDRESS ?? null,
        zone: anon.city_value ? zoneForCity(anon.city_value) : FALLBACK_ZONE,
        text_with_tokens: anon.text_with_tokens,
        attrs: jsonb(attrs),
        status: "received",
      })
      .returning("id")
      .executeTakeFirstOrThrow();

    const base = {
      request_id: request.id,
      task_id: null,
      org_id: "santa-hq",
      lane: null,
      actor_kind: "system",
      agent: "Intake",
      model: null,
      fallback_from: null,
      saw_text: null,
      ok: true,
      duration_ms: null,
    } as const;
    if (body.capture) {
      const captured = await writeEvent(
        {
          ...base,
          action: "capture_received",
          args: {
            source: body.source,
            audio_seconds: body.capture.audio_seconds,
            frames: body.capture.frames,
          },
          result: {},
        },
        trx,
      );
      written.push(captured);
      if (body.capture.raw_deleted) {
        written.push(
          await writeEvent(
            { ...base, action: "raw_deleted", args: {}, result: {} },
            trx,
          ),
        );
      }
    }
    const anonymised = await writeEvent(
      {
        ...base,
        action: "anonymised",
        args: { counts: anon.counts },
        result: { tokens: anon.tokens },
      },
      trx,
    );
    written.push(anonymised);

    return {
      request_id: request.id,
      subject_token: subject,
      text_with_tokens: anon.text_with_tokens,
    };
  });
  for (const row of written) shipEvent(row);
  return response;
}

export class IntakeError extends Error {}

export function registerIntake(
  app: FastifyInstance,
  startRequest: (requestId: number) => void,
): void {
  app.post(
    "/intake",
    { preHandler: requireKey(INTAKE_KEY_HEADER, "INTAKE_SECRET") },
    async (request, reply) => {
      const parsed = parseIntake(request.body);
      if (!parsed.ok) return reply.code(400).send({ error: parsed.error });
      let response: IntakeResponse;
      try {
        response = await intake(parsed.value);
      } catch (err) {
        if (err instanceof IntakeError) {
          return reply.code(400).send({ error: err.message });
        }
        // Never log the error itself: a database error can quote the values it was given.
        request.log.error("intake failed");
        return reply.code(500).send({ error: "intake failed" });
      }
      startRequest(response.request_id);
      return reply.code(201).send(response);
    },
  );
}
