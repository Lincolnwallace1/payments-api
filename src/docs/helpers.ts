import { z } from 'zod';
import ErrorsJson from '@assets/errors/Errors.json';

type ErrorCode = keyof typeof ErrorsJson;
type Json = Record<string, unknown>;

// remove ruido do JSON Schema gerado pelo zod ($schema e o regex longo de uuid, coberto por format: uuid)
const clean = (node: unknown): unknown => {
  if (Array.isArray(node)) return node.map(clean);
  if (node && typeof node === 'object') {
    const out: Json = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === '$schema') continue;
      if (k === 'pattern' && (node as Json).format === 'uuid') continue;
      out[k] = clean(v);
    }
    return out;
  }
  return node;
};

// schema de corpo gerado a partir do schema zod usado na validacao: documentacao e validacao nao divergem
export const fromZod = (schema: z.ZodType, extra: Json = {}): Json => ({
  ...(clean(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })) as Json),
  ...extra,
});

export const jsonBody = (schema: Json, examples?: Record<string, { summary: string; value: unknown }>) => ({
  required: true,
  content: { 'application/json': { schema, ...(examples && { examples }) } },
});

export const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

export const jsonResponse = (description: string, schema: Json, example?: unknown, headers?: Json) => ({
  description,
  ...(headers && { headers }),
  content: { 'application/json': { schema, ...(example !== undefined && { example }) } },
});

const errorExample = (code: ErrorCode, field?: string) => {
  const { status, ...detail } = ErrorsJson[code];
  return {
    success: false,
    status,
    timestamp: '2026-12-03T12:00:00.000Z',
    errors: [{ ...detail, status, ...(field && { field }) }],
  };
};

/** resposta de erro documentada com um exemplo por codigo do catalogo (Errors.json) */
export const errorResponse = (description: string, codes: (ErrorCode | [ErrorCode, string])[]) => ({
  description,
  content: {
    'application/json': {
      schema: ref('Error'),
      examples: Object.fromEntries(
        codes.map((c) => {
          const [code, field] = Array.isArray(c) ? c : [c];
          return [code, { summary: ErrorsJson[code].title, value: errorExample(code, field) }];
        }),
      ),
    },
  },
});

export const BearerSecurity = [{ BearerAuth: [] }];
