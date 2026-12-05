import { expect, test } from "vitest";
import {
  TRIAL_ENDED,
  canActivateExcursion,
  canWrite,
  countActiveExcursions,
  limitReachedMessage,
  maxActiveExcursions,
  trialStatus,
} from "./plan";
import type { ExcursionStatus } from "./types";

const NOW = new Date("2026-12-04T15:00:00.000Z");

function trips(...statuses: ExcursionStatus[]) {
  return statuses.map((status, index) => ({ id: `t${index}`, status }));
}

test("trial em dia mostra os dias que restam, arredondando para cima", () => {
  expect(trialStatus("2026-12-18T15:00:00.000Z", NOW)).toEqual({ expired: false, daysLeft: 14 });
  expect(trialStatus("2026-12-04T15:00:01.000Z", NOW)).toEqual({ expired: false, daysLeft: 1 });
});

test("trial vence exatamente no instante do fim; data inválida ou ausente falha fechada", () => {
  expect(trialStatus("2026-12-04T15:00:00.000Z", NOW).expired).toBe(true);
  expect(trialStatus("2026-12-01T00:00:00.000Z", NOW)).toEqual({ expired: true, daysLeft: 0 });
  expect(trialStatus("lixo", NOW).expired).toBe(true);
  expect(trialStatus(null, NOW).expired).toBe(true);
  expect(trialStatus(undefined, NOW).expired).toBe(true);
});

test("escrita bloqueada com teste encerrado e liberada com teste em dia", () => {
  expect(canWrite({ trialEndsAt: "2026-12-10T00:00:00.000Z" }, NOW)).toEqual({ ok: true });
  expect(canWrite({ trialEndsAt: "2026-12-01T00:00:00.000Z" }, NOW)).toEqual({
    ok: false,
    message: TRIAL_ENDED,
  });
  expect(canWrite({}, NOW).ok).toBe(false);
});

test("o plano inicial permite 3 excursões ativas", () => {
  expect(maxActiveExcursions()).toBe(3);
});

test("só 'open' e 'closed' contam como ativas", () => {
  expect(
    countActiveExcursions(trips("open", "closed", "draft", "completed", "cancelled")),
  ).toBe(2);
  expect(countActiveExcursions(trips("open", "closed"), "t0")).toBe(1);
});

test("criar a 4ª excursão ativa é recusado; a 3ª passa", () => {
  expect(canActivateExcursion(trips("open", "closed"), { status: "open" })).toEqual({ ok: true });
  expect(canActivateExcursion(trips("open", "closed", "open"), { status: "open" })).toEqual({
    ok: false,
    message: limitReachedMessage(3),
  });
});

test("concluídas, canceladas e rascunhos não ocupam vaga", () => {
  expect(
    canActivateExcursion(trips("open", "open", "completed", "cancelled", "draft"), {
      status: "open",
    }),
  ).toEqual({ ok: true });
});

test("reativar uma excursão com o limite cheio é recusado, mas editar uma ativa não", () => {
  const full = trips("open", "open", "open", "completed");
  expect(canActivateExcursion(full, { id: "t3", status: "open" }).ok).toBe(false);
  expect(canActivateExcursion(full, { id: "t3", status: "closed" }).ok).toBe(false);
  expect(canActivateExcursion(full, { id: "t0", status: "closed" })).toEqual({ ok: true });
  expect(canActivateExcursion(full, { id: "t0", status: "open" })).toEqual({ ok: true });
});

test("sair do estado ativo é sempre permitido", () => {
  const full = trips("open", "open", "open");
  expect(canActivateExcursion(full, { id: "t0", status: "completed" })).toEqual({ ok: true });
  expect(canActivateExcursion(full, { id: "t0", status: "cancelled" })).toEqual({ ok: true });
  expect(canActivateExcursion(full, { id: "t0", status: "draft" })).toEqual({ ok: true });
});
