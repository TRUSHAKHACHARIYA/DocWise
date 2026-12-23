import { prisma } from '../utils/prisma';
import { env } from '../config/env';
import { nmi } from '../utils/nmi';
import { Plan } from '@prisma/client';

export const syncUserPlan = async (
  userId: string,
  gatewaySubId: string,
  planId: string,
  status: string,
  periodEnd: number
) => {
  let plan: Plan = 'FREE';
  
  if (planId === env.NMI_PLAN_STARTER || planId === 'STARTER') plan = 'STARTER';
  else if (planId === env.NMI_PLAN_PRO || planId === 'PRO') plan = 'PRO';
  
  // If subscription is not active or trialing, downgrade to FREE
  const isPaidPlan = (status === 'active' || status === 'trialing');
  const finalPlan = isPaidPlan ? plan : 'FREE';

  return await prisma.user.update({
    where: { id: userId },
    data: {
      plan: finalPlan,
      subscription: {
        upsert: {
          create: {
            gatewaySubId,
            plan: finalPlan,
            status: isPaidPlan ? 'ACTIVE' : 'CANCELLED',
            currentPeriodEnd: new Date(periodEnd * 1000),
          },
          update: {
            gatewaySubId,
            plan: finalPlan,
            status: isPaidPlan ? 'ACTIVE' : 'CANCELLED',
            currentPeriodEnd: new Date(periodEnd * 1000),
          },
        },
      },
    },
  });
};

/** Stop a subscription at the payment gateway. One that no longer exists there counts as stopped. */
export async function cancelAtGateway(gatewaySubId: string): Promise<void> {
  try {
    await nmi.delete(`/subscriptions/${encodeURIComponent(gatewaySubId)}`);
  } catch (error: any) {
    if (error?.response?.status !== 404) throw error;
  }
}

/**
 * Stop charging a user whose account is about to be deleted. Throws if the
 * gateway can't be reached: deleting the account anyway would leave a card
 * being charged every month with nothing left to cancel it from.
 */
export async function cancelActiveSubscription(userId: string): Promise<void> {
  const subscription = await prisma.subscription.findUnique({ where: { userId } });
  if (subscription?.status === 'ACTIVE') await cancelAtGateway(subscription.gatewaySubId);
}
