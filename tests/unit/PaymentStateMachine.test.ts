import { allowedTransitions, canTransition, isTerminal } from '@modules/payment/domain/PaymentStateMachine';
import { PaymentStatus as S } from '@modules/payment/domain/PaymentStatus';

describe('PaymentStateMachine', () => {
  it.each([
    [S.CREATED, S.PROCESSING],
    [S.CREATED, S.CANCELLED],
    [S.CREATED, S.PARKED],
    [S.PROCESSING, S.PENDING],
    [S.PROCESSING, S.APPROVED],
    [S.PROCESSING, S.RETRYING],
    [S.PROCESSING, S.PARKED],
    // resultado tardio de uma cobranca (worker ou webhook) apos retry/estacionamento
    [S.RETRYING, S.APPROVED],
    [S.PARKED, S.APPROVED],
    [S.PARKED, S.RETRYING],
    [S.PENDING, S.APPROVED],
    [S.PENDING, S.EXPIRED],
    [S.PENDING, S.CANCELLING],
    [S.CANCELLING, S.CANCELLED],
    [S.CANCELLING, S.PENDING],
    [S.APPROVED, S.REFUNDING],
    [S.REFUNDING, S.REFUNDED],
    [S.REFUNDING, S.APPROVED],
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
    [S.PROCESSING, S.CREATED],
    [S.PENDING, S.REFUNDED],
    [S.REFUNDING, S.CANCELLED],
  ])('rejeita %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it('estados terminais nao possuem saidas', () => {
    for (const status of [S.DECLINED, S.FAILED, S.CANCELLED, S.EXPIRED, S.REFUNDED]) {
      expect(isTerminal(status)).toBe(true);
      expect(allowedTransitions(status)).toHaveLength(0);
    }
    for (const status of [S.APPROVED, S.RETRYING, S.PARKED, S.CANCELLING, S.REFUNDING]) {
      expect(isTerminal(status)).toBe(false);
    }
  });
});
