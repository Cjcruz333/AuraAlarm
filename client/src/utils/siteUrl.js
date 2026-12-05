export const PUBLIC_SITE_URL = 'https://auraalarm.com';

export const buildInviteLink = (referralCode) => {
  if (!referralCode) return '';
  return `${PUBLIC_SITE_URL}/?ref=${encodeURIComponent(referralCode)}`;
};

export const buildCompanionStatusUrl = (userId) => {
  return `${PUBLIC_SITE_URL}/companion-status/${encodeURIComponent(userId || 'demo-user-id')}`;
};
