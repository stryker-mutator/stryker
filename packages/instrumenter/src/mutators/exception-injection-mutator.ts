import * as babel from '@babel/core';
import { type NodePath } from '@babel/core';

import { deepCloneNode } from '../util/index.js';

import { NodeMutator } from './node-mutator.js';

const { types } = babel;

const INJECTED_ERROR_MESSAGE = 'Stryker: injected exception';

function createInjectedThrow(): babel.types.ThrowStatement {
  return types.throwStatement(
    types.newExpression(types.identifier('Error'), [
      types.stringLiteral(INJECTED_ERROR_MESSAGE),
    ]),
  );
}

function isConstructorBody(
  path: NodePath<babel.types.BlockStatement>,
): boolean {
  return (
    path.parentPath.isClassMethod() &&
    path.parentPath.node.kind === 'constructor'
  );
}

function isFirstStatementOfNonConstructorFunction(
  path: NodePath<babel.types.ReturnStatement>,
): boolean {
  return (
    path.key === 0 &&
    path.parentPath.isBlockStatement() &&
    path.parentPath.parentPath.isFunction() &&
    !isConstructorBody(path.parentPath)
  );
}

export const exceptionInjectionMutator: NodeMutator = {
  name: 'ExceptionInjection',
  disabledByDefault: true,

  *mutate(path) {
    // Expression-bodied arrow functions (`x => expr` -> `x => { throw new Error(...); }`):
    // preserves params, async, and TS annotations; throwing inside an async arrow rejects.
    if (
      path.isArrowFunctionExpression() &&
      !types.isBlockStatement(path.node.body)
    ) {
      const clone = deepCloneNode(path.node);
      clone.body = types.blockStatement([createInjectedThrow()]);
      yield clone;
    }

    // Non-empty function bodies: inject a throw at function entry.
    // Skip constructors (throw-before-super / TS parameter property pitfalls) and bodies
    // that already start with a throw statement (equivalent fault).
    if (
      path.isBlockStatement() &&
      path.parentPath.isFunction() &&
      path.node.body.length > 0 &&
      !types.isThrowStatement(path.node.body[0]) &&
      !isConstructorBody(path)
    ) {
      yield types.blockStatement([createInjectedThrow()]);
    }

    // Return statements: inject a throw at value-production exit.
    // Skip when the return is the first statement of a non-constructor function body,
    // where it would duplicate the function-entry throw above.
    if (
      path.isReturnStatement() &&
      !isFirstStatementOfNonConstructorFunction(path)
    ) {
      yield createInjectedThrow();
    }
  },
};
