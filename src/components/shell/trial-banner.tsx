import { CONTACT_WHATSAPP_PRICING_URL } from "@/lib/brand";
import type { Trial } from "@/lib/domain/plan";

export function trialBannerText(
  trial: Trial,
  active: number,
  max: number | null,
): string {
  if (trial.expired) {
    return "O teste grátis terminou. Você ainda vê tudo, mas não pode alterar.";
  }
  const days = trial.daysLeft === 1 ? "falta 1 dia" : `faltam ${trial.daysLeft} dias`;
  const slots = max === null ? "" : ` · ${active} de ${max} excursões ativas`;
  return `Teste grátis: ${days}${slots}`;
}

export function TrialBanner({
  trial,
  active,
  max,
}: {
  trial: Trial;
  active: number;
  max: number | null;
}) {
  return (
    <div
      role="status"
      className={
        trial.expired
          ? "border-b border-danger bg-paper-soft dark:bg-ink-soft"
          : "border-b border-line dark:border-line-dark"
      }
    >
      <p className="mx-auto flex max-w-[1120px] flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm lg:px-8">
        <span>{trialBannerText(trial, active, max)}</span>
        {trial.expired ? (
          <a
            href={CONTACT_WHATSAPP_PRICING_URL}
            className="inline-flex min-h-11 items-center underline"
          >
            Falar com a gente
          </a>
        ) : null}
      </p>
    </div>
  );
}
