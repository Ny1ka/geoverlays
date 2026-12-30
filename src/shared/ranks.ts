export const RANK_NAMES = ['Champion', ...['Master', 'Gold', 'Silver', 'Bronze'].flatMap((tier) => ['I', 'II', 'III', 'IV'].map((level) => `${tier} ${level}`))];
