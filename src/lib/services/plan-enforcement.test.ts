import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  context: { subjectId: "u", sessionId: "s", agencyId: "agency-A", role: "owner" as const },
  read: vi.fn(),
  insertExcursion: vi.fn(),
  updateExcursion: vi.fn(),
  insertBoardingPoint: vi.fn(),
  saveAgency: vi.fn(),
  paid: vi.fn(),
}));

vi.mock("@/lib/security/context", async () => {
  const actual = await vi.importActual<typeof import("@/lib/security/context")>(
    "@/lib/security/context",
  );
  return { ...actual, resolveTenantContext: async () => actual.createTestTenantContext(mocks.context) };
});
vi.mock("@/lib/repositories/agency", () => ({ readAgencyFromDatabase: mocks.read }));
vi.mock("@/lib/repositories/audit", () => ({ insertAuditLog: vi.fn() }));
vi.mock("@/lib/repositories/commands", () => ({
  WriteConflict: class extends Error {},
  insertExcursion: mocks.insertExcursion,
  updateExcursionRecord: mocks.updateExcursion,
  insertBoardingPoint: mocks.insertBoardingPoint,
  saveAgencyRecord: mocks.saveAgency,
  markInstallmentPaid: mocks.paid,
}));

import {
  addBoardingPoint,
  createExcursion,
  markPaid,
  saveAgency,
  updateExcursion,
} from "./commands";

const NOW = new Date("2026-12-04T15:00:00.000Z");
const FUTURE = "2026-12-10T00:00:00.000Z";
const PAST = "2026-12-01T00:00:00.000Z";

function data(trialEndsAt: string | undefined, statuses: string[] = []) {
  return {
    agency: { id: "agency-A", trialEndsAt },
    excursions: statuses.map((status, index) => ({ id: `trip-${index}`, status })),
    boardingPoints: [],
    passengers: [],
    seats: [],
    installments: [],
  };
}

const newTrip = {
  destination: "Aparecida",
  originCity: "",
  departureDate: "2026-12-20",
  returnDate: "",
  capacity: "15",
  boarding: "",
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  mocks.insertExcursion.mockResolvedValue("new-id");
});
afterEach(() => vi.useRealTimers());

test("teste encerrado: nenhuma escrita chega ao repositório", async () => {
  mocks.read.mockResolvedValue(data(PAST, ["open"]));
  const results = [
    await createExcursion(newTrip),
    await updateExcursion({
      id: "trip-0",
      destination: "X",
      originCity: "",
      departureDate: "2026-12-20",
      returnDate: "",
      status: "open",
    }),
    await addBoardingPoint({ excursionId: "trip-0", name: "Centro" }),
    await saveAgency({ name: "Agência", phone: "", city: "" }),
    await markPaid({ excursionId: "trip-0", passengerId: "p", installmentId: "i" }),
  ];
  for (const result of results) {
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("teste grátis terminou");
  }
  expect(mocks.insertExcursion).not.toHaveBeenCalled();
  expect(mocks.updateExcursion).not.toHaveBeenCalled();
  expect(mocks.insertBoardingPoint).not.toHaveBeenCalled();
  expect(mocks.saveAgency).not.toHaveBeenCalled();
  expect(mocks.paid).not.toHaveBeenCalled();
});

test("sem data de fim do teste, a escrita falha fechada", async () => {
  mocks.read.mockResolvedValue(data(undefined));
  expect((await createExcursion(newTrip)).ok).toBe(false);
  expect(mocks.insertExcursion).not.toHaveBeenCalled();
});

test("teste em dia: cria excursão e repassa o limite do plano ao repositório", async () => {
  mocks.read.mockResolvedValue(data(FUTURE, ["open", "closed"]));
  expect(await createExcursion(newTrip)).toEqual({ ok: true, id: "new-id" });
  expect(mocks.insertExcursion).toHaveBeenCalledOnce();
  expect(mocks.insertExcursion.mock.calls[0]?.[1]).toMatchObject({ maxActive: 3 });
});

test("a 4ª excursão ativa é recusada no servidor", async () => {
  mocks.read.mockResolvedValue(data(FUTURE, ["open", "closed", "open", "completed"]));
  const result = await createExcursion(newTrip);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.message).toContain("até 3 excursões ativas");
  expect(mocks.insertExcursion).not.toHaveBeenCalled();
});

test("reativar uma concluída com o limite cheio é recusado; editar uma ativa passa", async () => {
  mocks.read.mockResolvedValue(data(FUTURE, ["open", "open", "open", "completed"]));
  const base = { destination: "X", originCity: "", departureDate: "2026-12-20", returnDate: "" };
  expect((await updateExcursion({ ...base, id: "trip-3", status: "open" })).ok).toBe(false);
  expect(mocks.updateExcursion).not.toHaveBeenCalled();
  expect((await updateExcursion({ ...base, id: "trip-0", status: "closed" })).ok).toBe(true);
  expect((await updateExcursion({ ...base, id: "trip-1", status: "completed" })).ok).toBe(true);
  expect(mocks.updateExcursion).toHaveBeenCalledTimes(2);
  expect(mocks.updateExcursion.mock.calls[0]?.[1]).toMatchObject({ maxActive: 3 });
});
