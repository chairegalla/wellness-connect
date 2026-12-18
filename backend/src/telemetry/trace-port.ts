import { SpanKind, SpanStatusCode, metrics, trace } from '@opentelemetry/api';
import { PortError } from '../integrations/ports/common.js';

const SCOPE = 'wellness.integrations';

/** NestJS calls these on the adapter itself; exposing them here too would run them twice. */
const LIFECYCLE_HOOKS = new Set<PropertyKey>([
  'onModuleInit',
  'onApplicationBootstrap',
  'onModuleDestroy',
  'beforeApplicationShutdown',
  'onApplicationShutdown',
]);

type Method = (...args: unknown[]) => unknown;

/** `ok`, a port error code such as `NOT_FOUND`, or `UNEXPECTED` for any other error. */
function outcomeOf(error: unknown): string {
  return error instanceof PortError ? error.code : 'UNEXPECTED';
}

/** Answers such as "slot taken" are normal; only these mean that the external system is in trouble. */
function isFault(outcome: string): boolean {
  return outcome === 'UNAVAILABLE' || outcome === 'UNEXPECTED';
}

/**
 * Wraps an adapter so that each call gets a span and a duration metric, named after the port and
 * method. Arguments, results and error messages are never recorded: they can hold patient data.
 */
export function tracePort<T extends object>(port: string, adapterName: string, adapter: T): T {
  const wrapped = new Map<PropertyKey, Method>();

  function wrap(method: string, original: Method): Method {
    return (...args) => {
      const attributes = {
        'wellness.port': port,
        'wellness.port.method': method,
        'wellness.adapter': adapterName,
      };
      const startedAt = performance.now();
      return trace
        .getTracer(SCOPE)
        .startActiveSpan(`${port}.${method}`, { kind: SpanKind.CLIENT, attributes }, (span) => {
          const finish = (outcome: string): void => {
            span.setAttribute('wellness.outcome', outcome);
            if (isFault(outcome)) span.setStatus({ code: SpanStatusCode.ERROR });
            span.end();
            metrics
              .getMeter(SCOPE)
              .createHistogram('wellness.port.call.duration', { unit: 's' })
              .record((performance.now() - startedAt) / 1000, {
                ...attributes,
                'wellness.outcome': outcome,
              });
          };
          const fail = (error: unknown): never => {
            finish(outcomeOf(error));
            throw error;
          };
          try {
            const result = original.apply(adapter, args);
            if (result instanceof Promise) {
              return result.then((value: unknown) => {
                finish('ok');
                return value;
              }, fail);
            }
            finish('ok');
            return result;
          } catch (error) {
            return fail(error);
          }
        });
    };
  }

  return new Proxy(adapter, {
    get(target, key) {
      if (LIFECYCLE_HOOKS.has(key)) return undefined;
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== 'function' || typeof key !== 'string' || key === 'constructor') {
        return value;
      }
      let method = wrapped.get(key);
      if (!method) {
        method = wrap(key, value as Method);
        wrapped.set(key, method);
      }
      return method;
    },
  });
}
