/**
 * Excel functions HyperFormula 3.5 does not ship, added as HyperFormula function plugins:
 * CONCAT, AVERAGEIFS, RANK / RANK.EQ, MODE / MODE.SNGL. Also makes bare TRUE and FALSE work in
 * formulas (HyperFormula only knows the functions TRUE() and FALSE()), e.g. VLOOKUP(…, FALSE).
 */
import { CellError, ErrorType, FunctionArgumentType, FunctionPlugin, HyperFormula, SimpleRangeValue } from 'hyperformula';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** A number from a HyperFormula value (plain, or a typed number such as a date). */
function num(v: unknown): number | null {
  if (typeof v === 'number') return v;
  if (v && typeof v === 'object' && typeof (v as { val?: unknown }).val === 'number') return (v as { val: number }).val;
  return null;
}

function rangeNumbers(r: unknown): number[] {
  if (r instanceof SimpleRangeValue) return r.valuesFromTopLeftCorner().map(num).filter((x): x is number => x !== null);
  const n = num(r);
  return n === null ? [] : [n];
}

// CONCAT is CONCATENATE that also accepts ranges; HyperFormula's CONCATENATE already expands them.
const TextPlugin = HyperFormula.getFunctionPlugin('CONCATENATE') as unknown as typeof FunctionPlugin;
class ConcatPlugin extends (TextPlugin as Any) {
  static implementedFunctions = {
    CONCAT: { method: 'concat', parameters: [{ argumentType: FunctionArgumentType.STRING }], repeatLastArgs: 1, expandRanges: true },
  };
  concat(ast: Any, state: Any) {
    const self = this as Any;
    return self.runFunction(ast.args, state, self.metadata('CONCAT'), (...args: string[]) => ''.concat(...args));
  }
}

// AVERAGEIFS reuses the criteria engine behind SUMIFS (same criteria syntax and caching).
const CondPlugin = HyperFormula.getFunctionPlugin('SUMIFS') as unknown as typeof FunctionPlugin;
class AverageIfsPlugin extends (CondPlugin as Any) {
  static implementedFunctions = {
    AVERAGEIFS: {
      method: 'averageifs',
      parameters: [
        { argumentType: FunctionArgumentType.RANGE },
        { argumentType: FunctionArgumentType.RANGE },
        { argumentType: FunctionArgumentType.NOERROR },
      ],
      repeatLastArgs: 2,
    },
  };
  averageifs(ast: Any, state: Any) {
    const self = this as Any;
    return self.runFunction(ast.args, state, self.metadata('AVERAGEIFS'), (values: unknown, ...conds: unknown[]) => {
      const r = self.computeConditionalAggregationFunction(
        values,
        conds,
        'AVERAGEIFS',
        { s: 0, c: 0 },
        (a: { s: number; c: number }, b: { s: number; c: number }) => ({ s: a.s + b.s, c: a.c + b.c }),
        (v: unknown) => {
          const n = num(v);
          return n === null ? { s: 0, c: 0 } : { s: n, c: 1 };
        },
      );
      if (r instanceof CellError) return r;
      return r.c ? r.s / r.c : new CellError(ErrorType.DIV_BY_ZERO);
    });
  }
}

class StatsPlugin extends FunctionPlugin {
  static implementedFunctions = {
    RANK: {
      method: 'rank',
      parameters: [{ argumentType: FunctionArgumentType.NUMBER }, { argumentType: FunctionArgumentType.RANGE }, { argumentType: FunctionArgumentType.NUMBER, defaultValue: 0 }],
    },
    'RANK.EQ': {
      method: 'rank',
      parameters: [{ argumentType: FunctionArgumentType.NUMBER }, { argumentType: FunctionArgumentType.RANGE }, { argumentType: FunctionArgumentType.NUMBER, defaultValue: 0 }],
    },
    MODE: { method: 'mode', parameters: [{ argumentType: FunctionArgumentType.ANY }], repeatLastArgs: 1 },
    'MODE.SNGL': { method: 'mode', parameters: [{ argumentType: FunctionArgumentType.ANY }], repeatLastArgs: 1 },
  };
  rank(ast: Any, state: Any) {
    const name = ast.procedureName as string;
    return this.runFunction(ast.args, state, this.metadata(name), (n: number, range: unknown, order: number) => {
      const values = rangeNumbers(range);
      if (!values.includes(n)) return new CellError(ErrorType.NA);
      return 1 + values.filter((v) => (order ? v < n : v > n)).length;
    });
  }
  mode(ast: Any, state: Any) {
    const name = ast.procedureName as string;
    return this.runFunction(ast.args, state, this.metadata(name), (...args: unknown[]) => {
      const values = args.flatMap(rangeNumbers);
      const counts = new Map<number, number>();
      let best: number | null = null;
      let bestN = 1;
      for (const v of values) {
        const c = (counts.get(v) ?? 0) + 1;
        counts.set(v, c);
        if (c > bestN) {
          bestN = c;
          best = v;
        }
      }
      // Ties go to the value that appears first, like Excel.
      if (best !== null) best = values.find((v) => counts.get(v) === bestN) ?? best;
      return best ?? new CellError(ErrorType.NA);
    });
  }
}

let registered = false;

/** Register the extra functions once, before the first workbook is created. */
export function registerExtraFunctions(): void {
  if (registered) return;
  registered = true;
  const names = (fns: Record<string, unknown>) => ({ enGB: Object.fromEntries(Object.keys(fns).map((k) => [k, k])) });
  HyperFormula.registerFunctionPlugin(ConcatPlugin as Any, names(ConcatPlugin.implementedFunctions));
  HyperFormula.registerFunctionPlugin(AverageIfsPlugin as Any, names(AverageIfsPlugin.implementedFunctions));
  HyperFormula.registerFunctionPlugin(StatsPlugin as Any, names(StatsPlugin.implementedFunctions));
}

/** Make bare TRUE / FALSE usable as values in this workbook's formulas. */
export function addBooleanNames(hf: HyperFormula): void {
  for (const n of ['TRUE', 'FALSE']) {
    if (!hf.isItPossibleToAddNamedExpression(n, `=${n}()`)) continue;
    hf.addNamedExpression(n, `=${n}()`);
  }
}
