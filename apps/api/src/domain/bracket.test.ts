import { describe, expect, it } from "vitest";
import { buildMatchDefs, buildSlots, hasThirdPlaceMatch, placeQualifierSlots } from "./bracket.js";

const regs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i + 1}`, seed: null }));

describe("bracket generation", () => {
  it("numbers rounds down to the final and links each match to the next round", () => {
    const defs = buildMatchDefs("d1", buildSlots(regs(8), "random"));
    const byId = new Map(defs.map((m) => [m.id, m]));

    expect(defs.filter((m) => m.round === 3)).toHaveLength(4);
    expect(defs.filter((m) => m.round === 2)).toHaveLength(2);
    expect(defs.filter((m) => m.round === 1)).toHaveLength(1);

    for (const m of defs) {
      if (m.round === 1) {
        expect(m.nextMatchId).toBeNull();
        continue;
      }
      const next = byId.get(m.nextMatchId!)!;
      expect(next.round).toBe(m.round - 1);
      expect(next.position).toBe(Math.ceil(m.position / 2));
    }
  });

  it("fills the first phase and advances byes as walkovers", () => {
    const defs = buildMatchDefs("d1", buildSlots(regs(6), "random"));
    const first = defs.filter((m) => m.round === 3);
    const placed = first.flatMap((m) => [m.registration1Id, m.registration2Id]).filter(Boolean);

    expect(placed.sort()).toEqual(regs(6).map((r) => r.id).sort());
    const byes = first.filter((m) => m.status === "walkover");
    expect(byes).toHaveLength(2);
    for (const bye of byes) {
      const next = defs.find((m) => m.id === bye.nextMatchId)!;
      const winner = bye.registration1Id ?? bye.registration2Id;
      expect([next.registration1Id, next.registration2Id]).toContain(winner);
    }
  });
});

describe("placeQualifierSlots", () => {
  // Cada vaga (qualifierIds) tem de enfrentar um inscrito real: nem outra vaga, nem bye (null).
  const opponentsOk = (slots: (string | null)[], qualifierIds: string[]) =>
    slots.every((id, i) => {
      if (id === null || !qualifierIds.includes(id)) return true;
      const opp = slots[slots.length - 1 - i];
      return opp !== null && !qualifierIds.includes(opp);
    });

  it("mantém a ordem quando nenhuma vaga enfrenta vaga ou bye", () => {
    expect(placeQualifierSlots(["q1", "a", "b", "c"], ["q1"], [])).toEqual(["q1", "a", "b", "c"]);
  });

  it("sem vagas devolve os slots como vieram", () => {
    expect(placeQualifierSlots(["a", "b", "c", null], [], [])).toEqual(["a", "b", "c", null]);
  });

  it("desfaz vaga contra vaga trocando por inscrito sem cabeça", () => {
    const slots = ["q1", "a", "b", "q2"];
    const out = placeQualifierSlots(slots, ["q1", "q2"], [])!;
    expect([...out].sort()).toEqual([...slots].sort());
    expect(opponentsOk(out, ["q1", "q2"])).toBe(true);
  });

  it("não mexe em cabeça de chave", () => {
    const slots = ["q1", "s1", "a", "q2"];
    const out = placeQualifierSlots(slots, ["q1", "q2"], ["s1"])!;
    expect(out[1]).toBe("s1");
    expect([...out].sort()).toEqual([...slots].sort());
    expect(opponentsOk(out, ["q1", "q2"])).toBe(true);
  });

  it("vaga fora do índice 0 que já enfrenta inscrito real não sai do lugar", () => {
    expect(placeQualifierSlots(["a", "q1", "b", "c"], ["q1"], [])).toEqual(["a", "q1", "b", "c"]);
  });

  it("vaga que enfrenta bye troca com inscrito comum que enfrenta inscrito real, e o resto fica", () => {
    // rng 0: a primeira troca possível (posição 0 com a vaga em 1). Os demais inscritos não mudam de lado.
    expect(placeQualifierSlots(["a", "q1", null, "b"], ["q1"], [], () => 0)).toEqual(["q1", "a", null, "b"]);
  });

  it("o rng escolhe entre as trocas possíveis", () => {
    const slots = ["a", "q1", null, "b"];
    expect(placeQualifierSlots(slots, ["q1"], [], () => 0)).toEqual(["q1", "a", null, "b"]);
    expect(placeQualifierSlots(slots, ["q1"], [], () => 0.99)).toEqual(["a", "b", null, "q1"]);
  });

  it("devolve null quando a vaga cairia contra bye", () => {
    expect(placeQualifierSlots(["q1", "q2", "a", null], ["q1", "q2"], [])).toBeNull();
  });

  it("devolve null quando há mais vagas que inscritos reais", () => {
    expect(placeQualifierSlots(["q1", "q2", "q3", "a"], ["q1", "q2", "q3"], [])).toBeNull();
  });
});

describe("seeded first phase", () => {
  const seeded = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i + 1}`, seed: i + 1 }));
  const firstPhase = (n: number, entries: { id: string; seed: number | null }[]) => {
    const defs = buildMatchDefs("d1", buildSlots(entries, "seeded"));
    const round = Math.log2(Math.pow(2, Math.ceil(Math.log2(n))));
    return defs.filter((m) => m.round === round);
  };

  it("não põe cabeça 1 contra cabeça 2 nem 3 contra 4 na primeira fase", () => {
    for (let i = 0; i < 50; i++) {
      const pairs = firstPhase(6, seeded(6)).map((m) => [m.registration1Id, m.registration2Id].sort().join(" "));
      expect(pairs).not.toContain("s1 s2");
      expect(pairs).not.toContain("s3 s4");
    }
  });

  it("nunca deixa uma partida da primeira fase sem nenhum inscrito (bye contra bye)", () => {
    for (let n = 2; n <= 33; n++) {
      for (let i = 0; i < 20; i++) {
        const entries = Array.from({ length: n }, (_, j) => ({ id: `r${j + 1}`, seed: j < Math.min(n, 8) ? j + 1 : null }));
        for (const m of firstPhase(n, entries)) {
          expect(m.registration1Id !== null || m.registration2Id !== null, `n=${n}`).toBe(true);
        }
      }
    }
  });
});

describe("disputa de 3º lugar", () => {
  it("regra BWF: de 4 a 8 inscritos tem disputa; menos de 4 e de 9 em diante não", () => {
    expect([3, 4, 8, 9].map(hasThirdPlaceMatch)).toEqual([false, true, true, false]);
  });

  it("sem a opção, a chave é a mesma de antes", () => {
    expect(buildMatchDefs("d", ["a", "b", "c", "d"]).some((m) => m.stage === "third_place")).toBe(false);
  });

  it("com a opção: uma partida na rodada da final, alimentada pelos perdedores das duas semifinais", () => {
    const defs = buildMatchDefs("d", ["a", "b", "c", "d"], { thirdPlace: true });
    const bronze = defs.filter((m) => m.stage === "third_place");
    expect(bronze).toHaveLength(1);
    expect(bronze[0]).toMatchObject({ round: 1, position: 2, roundLabel: "Disputa de 3º lugar", nextMatchId: null, status: "pending" });
    const semis = defs.filter((m) => m.round === 2);
    expect(semis.map((s) => s.loserNextMatchId)).toEqual([bronze[0]!.id, bronze[0]!.id]);
    expect(semis.map((s) => s.loserNextSlot)).toEqual([1, 2]);
    // A final continua única e ninguém aponta para a disputa como "próxima" do vencedor.
    expect(defs.filter((m) => m.round === 1 && m.stage !== "third_place")).toHaveLength(1);
    expect(defs.some((m) => m.nextMatchId === bronze[0]!.id)).toBe(false);
  });

  it("chave de 8 vagas com 5 inscritos (byes): a disputa sai da semifinal real", () => {
    const defs = buildMatchDefs("d", ["a", "b", "c", "d", "e", null, null, null], { thirdPlace: true });
    expect(defs.filter((m) => m.stage === "third_place")).toHaveLength(1);
    expect(defs.filter((m) => m.round === 2).every((s) => s.loserNextMatchId !== null)).toBe(true);
  });

  it("chave de 2 vagas não tem disputa", () => {
    expect(buildMatchDefs("d", ["a", "b"], { thirdPlace: true }).some((m) => m.stage === "third_place")).toBe(false);
  });
});
