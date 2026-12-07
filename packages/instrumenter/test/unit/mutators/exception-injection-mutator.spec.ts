import { expect } from 'chai';

import { exceptionInjectionMutator as sut } from '../../../src/mutators/exception-injection-mutator.js';
import { expectJSMutation } from '../../helpers/expect-mutation.js';

describe(sut.name, () => {
  it('should have name "ExceptionInjection" and be disabled by default', () => {
    expect(sut.name).eq('ExceptionInjection');
    expect(sut.disabledByDefault).eq(true);
  });

  describe('expression-bodied arrow functions', () => {
    it('should replace the expression body with a throwing block', () => {
      expectJSMutation(
        sut,
        'const add = (a, b) => a + b;',
        { isExpressionContext: false },
        'const add = (a, b) => {\n  throw new Error("Stryker: injected exception");\n};',
      );
    });

    it('should preserve async and TypeScript parameter/return annotations', () => {
      expectJSMutation(
        sut,
        'const load = async (id: string): Promise<number> => fetchCount(id);',
        { isExpressionContext: false },
        'const load = async (id: string): Promise<number> => {\n  throw new Error("Stryker: injected exception");\n};',
      );
    });
  });

  describe('function bodies', () => {
    it('should mutate a function declaration body with a single return once (no duplicate on first-statement return)', () => {
      expectJSMutation(
        sut,
        'function answer() { return 42; }',
        { isExpressionContext: false },
        'function answer() {\n  throw new Error("Stryker: injected exception");\n}',
      );
    });

    it('should mutate both function entry and subsequent return statements when work precedes return', () => {
      expectJSMutation(
        sut,
        'function compute(x) { doWork(x); return x + 1; }',
        { isExpressionContext: false },
        'function compute(x) {\n  throw new Error("Stryker: injected exception");\n}',
        'function compute(x) { doWork(x); throw new Error("Stryker: injected exception"); }',
      );
    });

    it('should mutate function expressions, block-bodied arrows, async functions, and generators', () => {
      expectJSMutation(
        sut,
        'const fn = function () { work(); };',
        { isExpressionContext: false },
        'const fn = function () {\n  throw new Error("Stryker: injected exception");\n};',
      );
      expectJSMutation(
        sut,
        'const arrow = () => { work(); };',
        { isExpressionContext: false },
        'const arrow = () => {\n  throw new Error("Stryker: injected exception");\n};',
      );
      expectJSMutation(
        sut,
        'async function load() { await fetch("/api"); }',
        { isExpressionContext: false },
        'async function load() {\n  throw new Error("Stryker: injected exception");\n}',
      );
      expectJSMutation(
        sut,
        'function* gen() { yield 1; }',
        { isExpressionContext: false },
        'function* gen() {\n  throw new Error("Stryker: injected exception");\n}',
      );
    });

    it('should mutate object methods, class methods, private methods, getters, and setters', () => {
      expectJSMutation(
        sut,
        'const obj = { run() { work(); } };',
        { isExpressionContext: false },
        'const obj = { run() {\n  throw new Error("Stryker: injected exception");\n} };',
      );
      expectJSMutation(
        sut,
        'class Service { #step() { work(); } get value() { return this._v; } set value(v) { this._v = v; } }',
        { isExpressionContext: false },
        'class Service { #step() {\n  throw new Error("Stryker: injected exception");\n} get value() { return this._v; } set value(v) { this._v = v; } }',
        'class Service { #step() { work(); } get value() {\n  throw new Error("Stryker: injected exception");\n} set value(v) { this._v = v; } }',
        'class Service { #step() { work(); } get value() { return this._v; } set value(v) {\n  throw new Error("Stryker: injected exception");\n} }',
      );
    });

    it('should not mutate empty function bodies', () => {
      expectJSMutation(sut, 'function noop() {}', {
        isExpressionContext: false,
      });
      expectJSMutation(sut, 'const noop = () => {};', {
        isExpressionContext: false,
      });
    });

    it('should not mutate non-function block statements', () => {
      expectJSMutation(sut, '{ const a = 1; }', { isExpressionContext: false });
      expectJSMutation(sut, 'if (cond) { work(); }', {
        isExpressionContext: false,
      });
    });

    it('should not mutate function bodies that already begin with a throw statement', () => {
      expectJSMutation(sut, 'function fail() { throw new Error("boom"); }', {
        isExpressionContext: false,
      });
    });

    it('should not mutate class constructor bodies', () => {
      expectJSMutation(
        sut,
        'class Child extends Base { constructor(private x: number) { super(); init(x); } }',
        { isExpressionContext: false },
      );
    });
  });

  describe('return statements', () => {
    it('should mutate return statements inside conditional branches and catch blocks', () => {
      expectJSMutation(
        sut,
        'function parse(x) { if (x) return 1; try { work(); } catch { return 0; } }',
        { isExpressionContext: false },
        'function parse(x) {\n  throw new Error("Stryker: injected exception");\n}',
        'function parse(x) { if (x) throw new Error("Stryker: injected exception"); try { work(); } catch { return 0; } }',
        'function parse(x) { if (x) return 1; try { work(); } catch { throw new Error("Stryker: injected exception"); } }',
      );
    });

    it('should mutate explicit return statements inside constructors without mutating the constructor body', () => {
      expectJSMutation(
        sut,
        'class Box { constructor(x) { if (!x) return; this.x = x; } }',
        { isExpressionContext: false },
        'class Box { constructor(x) { if (!x) throw new Error("Stryker: injected exception"); this.x = x; } }',
      );
    });
  });
});
