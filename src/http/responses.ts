import { renderErrorSvg } from '../render/error-svg.js';
import { ERROR_CACHE_CONTROL, SVG_CONTENT_TYPE } from './constants.js';

export interface ErrorHints {
  width: number;
  height: number;
  scheme: 'light' | 'dark';
}

export function readErrorHints(raw: Record<string, string>): ErrorHints {
  const size = /^\d+$/.test(raw.size ?? '') ? Number(raw.size) : null;
  if (size !== null && Number.isFinite(size) && size >= 400 && size <= 1200) {
    return {
      width: size,
      height: size / 2,
      scheme: raw.scheme === 'dark' ? 'dark' : 'light',
    };
  }
  const width = /^\d+$/.test(raw.width ?? '') ? Number(raw.width) : 840;
  const height = /^\d+$/.test(raw.height ?? '') ? Number(raw.height) : 420;
  return {
    width: Number.isFinite(width) ? width : 840,
    height: Number.isFinite(height) ? height : 420,
    scheme: raw.scheme === 'dark' ? 'dark' : 'light',
  };
}

export function svgErrorResponse(
  message: string,
  status: number,
  hints: ErrorHints,
  title = 'Skill cloud unavailable',
  extraHeaders: Record<string, string> = {},
): Response {
  const svg = renderErrorSvg({
    message,
    width: hints.width,
    height: hints.height,
    scheme: hints.scheme,
    title,
  });
  return new Response(svg, {
    status,
    headers: {
      'Content-Type': SVG_CONTENT_TYPE,
      'Cache-Control': ERROR_CACHE_CONTROL,
      ...extraHeaders,
    },
  });
}

export function jsonErrorResponse(
  message: string,
  status: number,
  title = 'Request failed',
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify({ error: message, title }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}
