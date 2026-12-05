import { AppHeader } from "@/components/shell/app-header";
import { ErrorState } from "@/components/ui/error-state";
import { TrialBanner } from "@/components/shell/trial-banner";
import { todayInBrazil } from "@/lib/domain/dates";
import { countActiveExcursions, maxActiveExcursions, trialStatus } from "@/lib/domain/plan";
import { loadAgencyData } from "@/lib/db/source";
import { resolveTenantContext } from "@/lib/security/context";
import { isSecurityError } from "@/lib/security/errors";
import { projectDueAttention } from "@/lib/services/views";

export const dynamic = "force-dynamic";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let role: "owner" | "staff" | "guest" = "guest";
  let isAuthenticated = false;
  try {
    const context = await resolveTenantContext();
    role = context.role;
    isAuthenticated = true;
  } catch (error) {
    if (
      isSecurityError(error) &&
      (error.code === "unauthenticated" || error.code === "unconfigured")
    ) {
      // Modo trial inicial: permite acesso sem login. Atividades que exigem conta serão definidas depois.
      role = "guest";
    } else if (
      isSecurityError(error) &&
      (error.code === "no_membership" || error.code === "ambiguous_membership")
    ) {
      return (
        <main className="mx-auto w-full max-w-[1120px] px-5 pt-8 pb-16 lg:px-8">
          <ErrorState message="Não foi possível liberar o acesso desta conta." />
        </main>
      );
    } else {
      return (
        <main className="mx-auto w-full max-w-[1120px] px-5 pt-8 pb-16 lg:px-8">
          <ErrorState message="Não foi possível carregar o painel." />
        </main>
      );
    }
  }

  const today = todayInBrazil();
  const loaded = isAuthenticated ? await loadAgencyData() : { ok: false as const, error: "unauthenticated" as const };
  const attentionCount = loaded.ok
    ? projectDueAttention(loaded.data, today).length
    : null;
  const agencyName = loaded.ok ? (loaded.data.agency?.name ?? null) : null;
  const isGuest = role === "guest";
  const agency = loaded.ok ? loaded.data.agency : null;

  return (
    <>
      <AppHeader
        attentionCount={attentionCount}
        agencyName={agencyName ?? (isGuest ? "Modo teste" : null)}
        agencyHref={role === "owner" ? "/agencia" : null}
        isGuest={isGuest}
      />
      {loaded.ok && agency ? (
        <TrialBanner
          trial={trialStatus(agency.trialEndsAt, new Date())}
          active={countActiveExcursions(loaded.data.excursions)}
          max={maxActiveExcursions()}
        />
      ) : null}
      <main className="mx-auto w-full max-w-[1120px] px-5 pt-8 pb-16 lg:px-8">
        {children}
      </main>
    </>
  );
}
