/**
 * Integration tests against a real Postgres.
 * They run only when TEST_DATABASE_URL is set; `npx vitest run` stays green without it.
 *
 *   TEST_DATABASE_URL='postgresql://...' npx vitest run src/lib/db/plano.integration.test.ts
 *
 * Never point TEST_DATABASE_URL at the Neon main/production branch.
 */
import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

const state = vi.hoisted(() => ({
  context: null as null | {
    subjectId: string;
    sessionId: string;
    agencyId: string;
    role: "owner" | "staff";
  },
}));

vi.mock("@/lib/security/context", async () => {
  const actual = await vi.importActual<typeof import("@/lib/security/context")>(
    "@/lib/security/context",
  );
  const { SecurityError } = await import("@/lib/security/errors");
  return {
    ...actual,
    resolveTenantContext: async () => {
      if (!state.context) {
        throw new SecurityError("unauthenticated", "Sessão ausente.");
      }
      return actual.createTestTenantContext(state.context);
    },
  };
});

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim() ?? "";
const enabled = Boolean(testDatabaseUrl);

describe.skipIf(!enabled)("integração trial e limite de excursões (Postgres)", () => {
  const sql = enabled ? neon(testDatabaseUrl) : (null as unknown as ReturnType<typeof neon>);

  let userId = "";
  let agencyId = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabaseUrl;
    process.env.BETTER_AUTH_SECRET =
      process.env.TEST_BETTER_AUTH_SECRET?.trim() ||
      "integration-only-secret-do-not-use-in-prod-32";
    process.env.BETTER_AUTH_URL = "http://localhost:3000";
    await resetDatabase();
  }, 60_000);

  afterAll(async () => {
    if (enabled) await resetDatabase();
    delete process.env.DATABASE_URL;
    delete process.env.BETTER_AUTH_SECRET;
    delete process.env.BETTER_AUTH_URL;
  }, 60_000);

  beforeEach(() => {
    state.context = null;
  });

  async function resetDatabase() {
    await sql`
      truncate table
        room_assignments,
        rooms,
        installments,
        seats,
        passengers,
        boarding_points,
        excursions,
        agency_memberships,
        agencies,
        "session",
        "account",
        "verification",
        "user"
      restart identity cascade
    `;
  }

  async function seedAgency() {
    await resetDatabase();
    const { getAuth } = await import("@/lib/auth/server");
    const { provisionOwnerAgency } = await import("@/lib/auth/provision");
    const created = await getAuth().api.signUpEmail({
      body: {
        name: "Dona Plano",
        email: `plano.${crypto.randomUUID()}@example.com`,
        password: "senha-segura-1",
      },
      headers: new Headers(),
    });
    const provisioned = await provisionOwnerAgency({
      userId: created.user.id,
      agencyName: "Agência Plano",
    });
    userId = created.user.id;
    agencyId = provisioned.agencyId;
    state.context = {
      subjectId: userId,
      sessionId: crypto.randomUUID(),
      agencyId,
      role: "owner",
    };
  }

  async function newTrip(commands: typeof import("@/lib/services/commands")) {
    return commands.createExcursion({
      destination: "Aparecida",
      originCity: "Taubaté",
      departureDate: "2026-12-10",
      returnDate: "2026-12-12",
      capacity: "15",
      boarding: "Terminal",
    });
  }

  test("a agência nova entra com 14 dias de teste", { timeout: 60_000 }, async () => {
    await seedAgency();
    const rows = (await sql`
      select trial_ends_at > now() + interval '13 days' as ok from agencies where id = ${agencyId}
    `) as Array<{ ok: boolean }>;
    expect(rows[0]?.ok).toBe(true);
  });

  test("a 4ª excursão ativa é recusada; concluir uma libera a vaga; reativar respeita o limite", { timeout: 120_000 }, async () => {
    await seedAgency();
    const commands = await import("@/lib/services/commands");
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const result = await newTrip(commands);
      expect(result.ok, JSON.stringify(result)).toBe(true);
      if (result.ok) ids.push(result.id);
    }
    const fourth = await newTrip(commands);
    expect(fourth.ok).toBe(false);
    if (!fourth.ok) expect(fourth.message).toContain("até 3 excursões ativas");
    const count = (await sql`select count(*)::int as n from excursions where agency_id = ${agencyId}`) as Array<{ n: number }>;
    expect(count[0]?.n).toBe(3);

    const base = { destination: "Aparecida", originCity: "", departureDate: "2026-12-10", returnDate: "" };
    expect((await commands.updateExcursion({ ...base, id: ids[0]!, status: "completed" })).ok).toBe(true);
    const again = await newTrip(commands);
    expect(again.ok).toBe(true);
    const reopen = await commands.updateExcursion({ ...base, id: ids[0]!, status: "open" });
    expect(reopen.ok).toBe(false);
    expect((await commands.updateExcursion({ ...base, id: ids[1]!, status: "closed" })).ok).toBe(true);
  });

  test("o SQL também recusa passar do limite, mesmo sem a checagem do serviço", { timeout: 120_000 }, async () => {
    await seedAgency();
    const commands = await import("@/lib/services/commands");
    const repo = await import("@/lib/repositories/commands");
    const { createTestTenantContext } = await import("@/lib/security/context");
    for (let i = 0; i < 3; i += 1) {
      expect((await newTrip(commands)).ok).toBe(true);
    }
    const context = createTestTenantContext({ subjectId: userId, sessionId: "s", agencyId });
    await expect(
      repo.insertExcursion(context, {
        maxActive: 3,
        destination: "Burlando",
        originCity: null,
        departureAt: "2026-12-12T09:00:00.000Z",
        returnAt: null,
        vehicleCapacity: 1,
        vehicleLayout: "coach_2_2",
        seats: [{ seatNumber: 1, rowIndex: 1, side: "left", position: "window" }],
        boardingNames: [],
      }),
    ).rejects.toBeTruthy();
    const count = (await sql`select count(*)::int as n from excursions where agency_id = ${agencyId}`) as Array<{ n: number }>;
    expect(count[0]?.n).toBe(3);
    expect(
      await repo.insertExcursion(context, {
        maxActive: null,
        destination: "Sem limite",
        originCity: null,
        departureAt: "2026-12-12T09:00:00.000Z",
        returnAt: null,
        vehicleCapacity: 1,
        vehicleLayout: "coach_2_2",
        seats: [{ seatNumber: 1, rowIndex: 1, side: "left", position: "window" }],
        boardingNames: [],
      }),
    ).toBeTruthy();
  });

  test("com o teste encerrado, toda escrita é recusada e nada é gravado", { timeout: 120_000 }, async () => {
    await seedAgency();
    const commands = await import("@/lib/services/commands");
    const trip = await newTrip(commands);
    expect(trip.ok).toBe(true);
    if (!trip.ok) return;
    await sql`update agencies set trial_ends_at = now() - interval '1 minute' where id = ${agencyId}`;

    const blocked = await newTrip(commands);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.message).toContain("teste grátis terminou");
    const edit = await commands.updateExcursion({
      id: trip.id,
      destination: "Outro destino",
      originCity: "",
      departureDate: "2026-12-10",
      returnDate: "",
      status: "open",
    });
    expect(edit.ok).toBe(false);
    const rows = (await sql`select count(*)::int as n, min(destination) as d from excursions where agency_id = ${agencyId}`) as Array<{ n: number; d: string }>;
    expect(rows[0]).toEqual({ n: 1, d: "Aparecida" });

    // A leitura continua liberada.
    const { readAgencyFromDatabase } = await import("@/lib/repositories/agency");
    const { createTestTenantContext } = await import("@/lib/security/context");
    const data = await readAgencyFromDatabase(
      createTestTenantContext({ subjectId: userId, sessionId: "s", agencyId }),
    );
    expect(data.excursions).toHaveLength(1);

    // Estendido o prazo, a escrita volta.
    await sql`update agencies set trial_ends_at = now() + interval '7 days' where id = ${agencyId}`;
    expect((await newTrip(commands)).ok).toBe(true);
  });
});
