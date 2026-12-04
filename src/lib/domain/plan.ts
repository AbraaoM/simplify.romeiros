import { PRICING } from "@/lib/brand";
import { isActiveExcursion } from "./active";
import type { Excursion, ExcursionStatus } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

export const TRIAL_ENDED =
  "O teste grátis terminou. Fale com a gente para continuar usando o Caravaneiro.";

export function limitReachedMessage(max: number): string {
  return `Seu plano permite até ${max} excursões ativas (abertas ou fechadas). Conclua ou cancele uma excursão, ou fale com a gente para liberar mais.`;
}

export type Trial = { expired: boolean; daysLeft: number };

/**
 * Lê o fim do teste. Data ausente ou inválida conta como teste encerrado:
 * na dúvida, a escrita falha fechada.
 */
export function trialStatus(trialEndsAt: string | null | undefined, now: Date): Trial {
  const end = trialEndsAt ? new Date(trialEndsAt).getTime() : Number.NaN;
  if (Number.isNaN(end) || end <= now.getTime()) {
    return { expired: true, daysLeft: 0 };
  }
  return { expired: false, daysLeft: Math.ceil((end - now.getTime()) / DAY_MS) };
}

/**
 * Máximo de excursões ativas da agência (null = sem limite).
 * Ainda não há coluna de plano nem pagamento: toda agência está no plano
 * inicial. Quando existir `agencies.plan`, só esta função muda.
 */
export function maxActiveExcursions(): number | null {
  const starter = PRICING.plans.find((plan) => plan.id === "starter");
  return starter ? starter.maxActiveExcursions : 3;
}

export function countActiveExcursions(
  excursions: Array<Pick<Excursion, "id" | "status">>,
  exceptId?: string,
): number {
  return excursions.filter(
    (item) => item.id !== exceptId && isActiveExcursion(item.status),
  ).length;
}

export type Gate = { ok: true } | { ok: false; message: string };

/** Escrita só com teste em dia. Leitura continua liberada. */
export function canWrite(agency: { trialEndsAt?: string | null }, now: Date): Gate {
  return trialStatus(agency.trialEndsAt, now).expired
    ? { ok: false, message: TRIAL_ENDED }
    : { ok: true };
}

/**
 * Criar uma excursão (abre como "open") ou levar uma existente para um status
 * ativo consome uma vaga. Manter uma já ativa ativa não consome.
 */
export function canActivateExcursion(
  excursions: Array<Pick<Excursion, "id" | "status">>,
  next: { id?: string; status: ExcursionStatus },
): Gate {
  if (!isActiveExcursion(next.status)) return { ok: true };
  const max = maxActiveExcursions();
  if (max === null) return { ok: true };
  const current = next.id ? excursions.find((item) => item.id === next.id) : undefined;
  if (current && isActiveExcursion(current.status)) return { ok: true };
  return countActiveExcursions(excursions, next.id) >= max
    ? { ok: false, message: limitReachedMessage(max) }
    : { ok: true };
}
