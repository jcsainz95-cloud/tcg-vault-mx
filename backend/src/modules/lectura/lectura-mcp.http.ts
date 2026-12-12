/**
 * lectura-mcp.http.ts — 🔒 §LECTURA-MCP: la PUERTA HTTP de `POST /api/v1/lectura/mcp` ANTES del parser global (que admite 100 KB y
 * responde 400 a un JSON roto). Aquí: (1) `Origin` ajeno ⇒ 403; (2) cuerpo ≤ 16 KB (si no ⇒ 413); (3) JSON roto ⇒ se anota y el
 * controlador responde `-32700` DESPUÉS del guard (un JSON roto sin token sigue siendo 401). Toda respuesta de aquí lleva
 * `no-store` + `noindex`. Solo atiende `POST` en la ruta exacta; lo demás sigue su camino (`405`/`404`).
 */
import type { NextFunction, Request, Response } from 'express';
import { json } from 'express';
import { isAllowedMcpOrigin, JSONRPC, MCP_MAX_BODY_BYTES } from './lectura-mcp';

export const LECTURA_MCP_PATH = '/api/v1/lectura/mcp';
export type McpHttpRequest = Request & { mcpParseError?: boolean };

export const setMcpHeaders = (res: Response): void => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
};

const reject = (res: Response, status: number, code: number, message: string): void => {
  setMcpHeaders(res);
  res.status(status).json({ jsonrpc: '2.0', id: null, error: { code, message } });
};

export function lecturaMcpBodyMiddleware() {
  // `strict:false`: un cuerpo que no es objeto (p. ej. `5`) llega como valor y el despachador responde -32600, no -32700.
  const parse = json({ limit: MCP_MAX_BODY_BYTES, strict: false, type: 'application/json' });
  return (req: McpHttpRequest, res: Response, next: NextFunction): void => {
    if (req.method !== 'POST' || req.path !== '/') return next();
    if (!isAllowedMcpOrigin(req.headers.origin)) return reject(res, 403, JSONRPC.INVALID_REQUEST, 'Origin not allowed');
    parse(req, res, (err?: unknown) => {
      if (!err) return next();
      const e = err as { type?: string; status?: number };
      if (e.type === 'entity.too.large' || e.status === 413) return reject(res, 413, JSONRPC.INVALID_REQUEST, 'Request body too large');
      req.body = undefined;
      req.mcpParseError = true;
      next();
    });
  };
}
