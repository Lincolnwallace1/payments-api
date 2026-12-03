import { allowedTransitions, canTransition, isTerminal } from '@modules/payment/domain/PaymentStateMachine';
import { PaymentStatus as S } from '@modules/payment/domain/PaymentStatus';

describe('PaymentStateMachine', () => {
  it.each([
    [S.CREATED, S.PROCESSING],
    [S.CREATED, S.CANCELLED],
    [S.PROCESSING, S.PENDING],
    [S.PROCESSING, S.APPROVED],
    [S.PROCESSING, S.CREATED],
    [S.PENDING, S.APPROVED],
    [S.PENDING, S.EXPIRED],
    [S.APPROVED, S.REFUNDED],
  ])('permite %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it.each([
    [S.APPROVED, S.CANCELLED],
    [S.APPROVED, S.DECLINED],
    [S.DECLINED, S.APPROVED],
    [S.REFUNDED, S.APPROVED],
    [S.CREATED, S.APPROVED],
    [S.PROCESSING, S.CANCELLED],
    [S.PENDING, S.REFUNDED],
  ])('rejeita %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it('estados terminais nao possuem saidas', () => {
    for (const status of [S.DECLINED, S.FAILED, S.CANCELLED, S.EXPIRED, S.REFUNDED]) {
      expect(isTerminal(status)).toBe(true);
      expect(allowedTransitions(status)).toHaveLength(0);
    }
    expect(isTerminal(S.APPROVED)).toBe(false);
  });
});
