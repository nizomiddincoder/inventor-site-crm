import { formatCurrency } from '@edu-crm/shared';
import { prisma } from '../../lib/prisma';
import { sendTelegramMessage, tgEscape } from '../../lib/telegram';

/** Tell the student in the Telegram bot that their payment was confirmed/rejected. Never throws. */
export async function notifyStudentPaymentDecision(
  studentId: string,
  decision: { confirmed: true; amount: number; courseName?: string } | { confirmed: false; amount: number; reason?: string | null; courseName?: string }
): Promise<number> {
  try {
    const accounts = await prisma.telegramAccount.findMany({
      where: { studentId, role: 'STUDENT' },
      select: { chatId: true, organizationId: true },
    });
    if (!accounts.length) return 0;
    const course = decision.courseName ? ` (${tgEscape(decision.courseName)})` : '';
    const text = decision.confirmed
      ? `✅ To'lovingiz tasdiqlandi: <b>${formatCurrency(decision.amount)}</b>${course}. Rahmat!`
      : `❌ To'lov tasdiqlanmadi: ${formatCurrency(decision.amount)}${course}.` +
        (decision.reason ? `\nSabab: ${tgEscape(decision.reason)}` : '') +
        "\nSavollar bo'lsa, administratorga murojaat qiling.";
    const results = await Promise.all(accounts.map((a) => sendTelegramMessage(a.organizationId, a.chatId.toString(), text)));
    return results.filter(Boolean).length;
  } catch {
    return 0;
  }
}
