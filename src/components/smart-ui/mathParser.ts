import type { SmartUIWidget } from '../../types/jarvis';

export interface ParsedQuadratic {
  a: number;
  b: number;
  c: number;
  varName: string;
  originalEq: string;
}

export interface ScribeLine {
  text: string;
  annotation?: string;
  isAnswer?: boolean;
}

export function extractScribeLines(parsed: ParsedQuadratic): ScribeLine[] {
  const v = parsed.varName;
  const a = parsed.a;
  const b = parsed.b;
  const c = parsed.c;

  const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2))));

  const disc = b * b - 4 * a * c;
  const roots: string[] = [];
  if (disc > 0) {
    const r1 = (-b + Math.sqrt(disc)) / (2 * a);
    const r2 = (-b - Math.sqrt(disc)) / (2 * a);
    roots.push(`${v} = ${fmtNum(r1)}`, `${v} = ${fmtNum(r2)}`);
  } else if (disc === 0) {
    const r = -b / (2 * a);
    roots.push(`${v} = ${fmtNum(r)}`);
  }

  const gcd = (x: number, y: number): number => (!y ? Math.abs(x) : gcd(y, x % y));
  const commonDiv = Math.abs(gcd(gcd(a, b), c));
  const simpA = commonDiv > 1 ? a / commonDiv : a;
  const simpB = commonDiv > 1 ? b / commonDiv : b;
  const simpC = commonDiv > 1 ? c / commonDiv : c;

  const formatPoly = (ca: number, cb: number, cc: number) => {
    const parts: string[] = [];
    if (ca !== 0) parts.push(`${ca === 1 ? '' : ca === -1 ? '−' : ca}${v}²`);
    if (cb !== 0) parts.push(`${cb > 0 ? `+ ${cb === 1 ? '' : cb}` : `− ${Math.abs(cb) === 1 ? '' : Math.abs(cb)}`}${v}`);
    if (cc !== 0) parts.push(`${cc > 0 ? `+ ${cc}` : `− ${Math.abs(cc)}`}`);
    return `${parts.join(' ')} = 0`;
  };

  const standardEq = formatPoly(a, b, c);
  const simplifiedEq = formatPoly(simpA, simpB, simpC);

  const prettyOrig = parsed.originalEq
    .replace(/\^2/g, '²')
    .replace(/\s*-\s*/g, ' − ')
    .replace(/\s*\+\s*/g, ' + ')
    .replace(/\s+/g, ' ')
    .trim();

  const lines: ScribeLine[] = [
    { text: prettyOrig },
  ];

  if (prettyOrig !== standardEq) {
    lines.push({ text: standardEq, annotation: 'group terms' });
  }

  if (commonDiv > 1) {
    lines.push({ text: simplifiedEq, annotation: `÷ ${commonDiv}` });
  }

  // Check if integer roots for clean factoring
  if (roots.length === 2 && disc > 0 && Math.sqrt(disc) % 1 === 0) {
    const r1 = (-b + Math.sqrt(disc)) / (2 * a);
    const r2 = (-b - Math.sqrt(disc)) / (2 * a);
    const sign1 = r1 > 0 ? `− ${r1}` : `+ ${Math.abs(r1)}`;
    const sign2 = r2 > 0 ? `− ${r2}` : `+ ${Math.abs(r2)}`;
    lines.push({ text: `(${v} ${sign1})(${v} ${sign2}) = 0`, annotation: 'factor' });
  }

  if (roots.length > 0) {
    lines.push({
      text: roots.join(',   '),
      isAnswer: true,
    });
  }

  return lines;
}

export function parseQuadraticEquation(raw: string): ParsedQuadratic | null {
  if (!raw) return null;
  // Normalize unicode superscripts & spoken "squared" first
  const cleaned = raw
    .replace(/[²]/g, '^2')
    .replace(/\s*\bsquared\b/gi, '^2')
    .replace(/[−–]/g, '-');

  // Strict single-letter algebraic term matcher (never swallows letters from conversational words)
  const singleTerm =
    '(?:(?:\\d+(?:\\.\\d+)?(?:(?<![a-zA-Z])[a-zA-Z](?![a-zA-Z])(?:\\^2)?)?)|(?:(?<![a-zA-Z])[a-zA-Z](?![a-zA-Z])(?:\\^2)?))';
  const sidePat = `([+-]?\\s*${singleTerm}(?:\\s*[+-]\\s*${singleTerm})*)`;
  const eqRegex = new RegExp(`${sidePat}\\s*=\\s*${sidePat}`, 'g');

  let match: RegExpExecArray | null;
  let bestMatch: { left: string; right: string } | null = null;

  while ((match = eqRegex.exec(cleaned)) !== null) {
    const leftCandidate = match[1].trim();
    const rightCandidate = match[2].trim();
    if (!leftCandidate || !rightCandidate) continue;
    // Prefer candidates containing ^2 or digits
    if (leftCandidate.includes('^2') || rightCandidate.includes('^2')) {
      bestMatch = { left: leftCandidate, right: rightCandidate };
      break;
    }
    if (!bestMatch) {
      bestMatch = { left: leftCandidate, right: rightCandidate };
    }
  }

  if (!bestMatch) return null;

  const leftStr = bestMatch.left.replace(/\s+/g, ' ').trim();
  const rightStr = bestMatch.right.replace(/\s+/g, ' ').trim();

  // Identify single-letter variable (prefer the letter attached to ^2 or digits)
  const combined = `${leftStr} ${rightStr}`;
  const varMatch =
    combined.match(/([a-zA-Z])\^2/) ||
    combined.match(/\d\s*([a-zA-Z])\b/) ||
    combined.match(/\b([a-zA-Z])\b/);
  const varName = varMatch ? varMatch[1] : 'x';

  function parseSide(side: string) {
    const terms = side.replace(/\s+/g, '').match(/[+-]?[^+-]+/g) || [];
    let a = 0;
    let b = 0;
    let c = 0;

    for (const term of terms) {
      // Strictly validate algebraic term to prevent prose letters from corrupting coeffs
      if (term === `${varName}^2` || term === `+${varName}^2`) {
        a += 1;
      } else if (term === `-${varName}^2`) {
        a -= 1;
      } else if (new RegExp(`^[+-]?\\d+(?:\\.\\d+)?${varName}\\^2$`).test(term)) {
        const coef = parseFloat(term.replace(`${varName}^2`, ''));
        if (!isNaN(coef)) a += coef;
      } else if (term === varName || term === `+${varName}`) {
        b += 1;
      } else if (term === `-${varName}`) {
        b -= 1;
      } else if (new RegExp(`^[+-]?\\d+(?:\\.\\d+)?${varName}$`).test(term)) {
        const coef = parseFloat(term.replace(varName, ''));
        if (!isNaN(coef)) b += coef;
      } else if (/^[+-]?\d+(?:\.\d+)?$/.test(term)) {
        const val = parseFloat(term);
        if (!isNaN(val)) c += val;
      }
    }
    return { a, b, c };
  }

  const left = parseSide(leftStr);
  const right = parseSide(rightStr);

  const a = left.a - right.a;
  const b = left.b - right.b;
  const c = left.c - right.c;

  if (a === 0 && b === 0) return null;

  return {
    a,
    b,
    c,
    varName,
    originalEq: `${leftStr} = ${rightStr}`,
  };
}

export function detectAndSynthesizeMathWidget(
  userText: string,
  jarvisText: string
): SmartUIWidget | null {
  const combined = `${userText} ${jarvisText}`;
  const shouldSynthesize =
    combined.includes('^2') ||
    combined.includes('²') ||
    combined.toLowerCase().includes('squared') ||
    combined.includes('interactive math display') ||
    combined.includes('step-by-step') ||
    combined.includes('simplify the equation') ||
    combined.includes('solve for');

  if (!shouldSynthesize) return null;

  // Parse userText FIRST independently so assistant prose never leaks into the equation parser
  const parsed = parseQuadraticEquation(userText) || parseQuadraticEquation(jarvisText);
  if (!parsed || parsed.a === 0) return null;

  const v = parsed.varName;
  const a = parsed.a;
  const b = parsed.b;
  const c = parsed.c;

  const disc = b * b - 4 * a * c;
  const roots: string[] = [];
  if (disc > 0) {
    const r1 = (-b + Math.sqrt(disc)) / (2 * a);
    const r2 = (-b - Math.sqrt(disc)) / (2 * a);
    roots.push(`${v}₁ = ${r1.toFixed(3)}`, `${v}₂ = ${r2.toFixed(3)}`);
  } else if (disc === 0) {
    const r = -b / (2 * a);
    roots.push(`${v} = ${r.toFixed(3)}`);
  } else {
    const real = (-b / (2 * a)).toFixed(3);
    const imag = (Math.sqrt(-disc) / (2 * Math.abs(a))).toFixed(3);
    roots.push(`${v}₁ = ${real} + ${imag}i`, `${v}₂ = ${real} - ${imag}i`);
  }

  // Check if coefficients have a common divisor (e.g. 2, -4, -70 -> divide by 2)
  const gcd = (x: number, y: number): number => (!y ? Math.abs(x) : gcd(y, x % y));
  const commonDiv = Math.abs(gcd(gcd(a, b), c));
  const simpA = commonDiv > 1 ? a / commonDiv : a;
  const simpB = commonDiv > 1 ? b / commonDiv : b;
  const simpC = commonDiv > 1 ? c / commonDiv : c;

  const standardEq = `${a !== 1 ? a : ''}${v}² ${b >= 0 ? `+ ${b}` : `- ${Math.abs(b)}`}${v} ${c >= 0 ? `+ ${c}` : `- ${Math.abs(c)}`} = 0`;
  const simplifiedEq =
    commonDiv > 1
      ? `${simpA !== 1 ? simpA : ''}${v}² ${simpB >= 0 ? `+ ${simpB}` : `- ${Math.abs(simpB)}`}${v} ${simpC >= 0 ? `+ ${simpC}` : `- ${Math.abs(simpC)}`} = 0`
      : standardEq;

  const steps = [
    {
      step: 1,
      explanation: `Group and subtract all terms to one side to reach standard quadratic form: ${standardEq}.`,
      latex: `${a}${v}^2 ${b >= 0 ? `+ ${b}` : `- ${Math.abs(b)}`}${v} ${c >= 0 ? `+ ${c}` : `- ${Math.abs(c)}`} = 0`,
    },
    ...(commonDiv > 1
      ? [
          {
            step: 2,
            explanation: `Divide both sides by common factor ${commonDiv} to simplify: ${simplifiedEq}.`,
            latex: `${simpA !== 1 ? simpA : ''}${v}^2 ${simpB >= 0 ? `+ ${simpB}` : `- ${Math.abs(simpB)}`}${v} ${simpC >= 0 ? `+ ${simpC}` : `- ${Math.abs(simpC)}`} = 0`,
          },
        ]
      : []),
    {
      step: commonDiv > 1 ? 3 : 2,
      explanation: `Compute discriminant Δ = b² − 4ac = (${b})² − 4(${a})(${c}) = ${disc}.`,
      latex: `\\Delta = ${disc}`,
    },
    {
      step: commonDiv > 1 ? 4 : 3,
      explanation: `Apply the quadratic formula ${v} = (−b ± √Δ)/(2a) yielding solutions: ${roots.join(' and ')}.`,
      latex: roots.join(' \\quad '),
    },
  ];

  return {
    id: `math-synth-${Date.now()}`,
    type: 'math',
    title: `Quadratic Derivation: ${parsed.originalEq}`,
    description: `Interactive mathematical chalkboard solving ${parsed.originalEq} for ${v}`,
    data: {
      formulaName: `${parsed.originalEq}`,
      latex: `${parsed.originalEq} \\implies ${simplifiedEq}`,
      graphType: 'parabola',
      variables: [
        { name: 'a', value: a, min: -10, max: 10, step: 0.5, label: `Coeff a (${v}²)` },
        { name: 'b', value: b, min: -25, max: 25, step: 1, label: `Coeff b (${v})` },
        { name: 'c', value: c, min: -100, max: 50, step: 1, label: 'Constant c' },
      ],
      steps,
      scribeLines: extractScribeLines(parsed),
    },
  };
}
