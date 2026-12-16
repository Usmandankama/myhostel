import { Op, type Transaction } from "sequelize";
import { badRequest } from "../../lib/errors";
import { generateOneTimeToken, hashToken } from "../../lib/tokens";
import { User, UserToken, type TokenPurpose } from "../../models";

const HOUR = 60 * 60 * 1000;

export const TOKEN_TTL: Record<TokenPurpose, number> = {
  verify_email: 24 * HOUR,
  reset_password: 1 * HOUR,
  invite: 7 * 24 * HOUR,
};

/** Creates a one-time token for an email link, replacing any unused one with the same purpose. */
export async function issueToken(userId: string, purpose: TokenPurpose, transaction?: Transaction) {
  await UserToken.destroy({ where: { userId, purpose, usedAt: null }, transaction });
  const { token, tokenHash } = generateOneTimeToken();
  await UserToken.create(
    { userId, purpose, tokenHash, expiresAt: new Date(Date.now() + TOKEN_TTL[purpose]) },
    { transaction },
  );
  return token;
}

/**
 * Marks a token used and returns its user. The update is atomic, so a token works once
 * even if two requests race.
 */
export async function consumeToken(token: string, purposes: TokenPurpose[], transaction?: Transaction) {
  const [count, rows] = await UserToken.update(
    { usedAt: new Date() },
    {
      where: {
        tokenHash: hashToken(token),
        purpose: { [Op.in]: purposes },
        usedAt: null,
        expiresAt: { [Op.gt]: new Date() },
      },
      returning: true,
      transaction,
    },
  );
  const row = rows[0];
  const user = count === 1 && row ? await User.findByPk(row.userId, { transaction }) : null;
  if (!row || !user) {
    throw badRequest("INVALID_TOKEN", "This link is invalid or has expired. Ask for a new one.", {
      token: "Invalid or expired.",
    });
  }
  return { user, purpose: row.purpose };
}
