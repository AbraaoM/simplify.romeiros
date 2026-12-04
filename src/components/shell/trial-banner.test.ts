import { expect, test } from "vitest";
import { trialBannerText } from "./trial-banner";

test("mostra dias restantes e vagas ativas", () => {
  expect(trialBannerText({ expired: false, daysLeft: 12 }, 2, 3)).toBe(
    "Teste grátis: faltam 12 dias · 2 de 3 excursões ativas",
  );
  expect(trialBannerText({ expired: false, daysLeft: 1 }, 0, 3)).toBe(
    "Teste grátis: falta 1 dia · 0 de 3 excursões ativas",
  );
  expect(trialBannerText({ expired: false, daysLeft: 5 }, 4, null)).toBe(
    "Teste grátis: faltam 5 dias",
  );
});

test("teste encerrado avisa que ficou só leitura e não cita preço", () => {
  const text = trialBannerText({ expired: true, daysLeft: 0 }, 1, 3);
  expect(text).toContain("terminou");
  expect(text).not.toContain("R$");
});
