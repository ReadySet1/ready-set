import { sanitizePlainText } from '@/lib/realtime/sanitize-text';

export interface RegistrationMessageFields {
  userType: string | undefined;
  name: string | undefined;
  email: string | undefined;
  company: string | undefined;
}

/**
 * The start of each paragraph up to its closing tag, the next paragraph, or
 * the end of the message. Lazy with a lookahead, so the work stays linear in
 * the message length even when tags are never closed.
 */
const PARAGRAPH = /<p\b[^>]*>([\s\S]*?)(?=<\/p\s*>|<p\b|$)/gi;

const ENTITIES: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&amp;': '&',
};

const decodeEntities = (text: string): string =>
  text.replace(/&(?:lt|gt|quot|#39|amp);/g, (entity) => ENTITIES[entity] ?? entity);

const paragraphTexts = (message: string): string[] => {
  const texts: string[] = [];
  for (const match of message.matchAll(PARAGRAPH)) {
    texts.push(decodeEntities(sanitizePlainText(match[1] ?? '')));
  }
  return texts;
};

const fieldValue = (texts: string[], label: string): string | undefined => {
  const paragraph = texts.find((text) => text.includes(label));
  return paragraph?.split(': ')[1]?.trim();
};

/**
 * Read the sign-up notification fields out of a message built as
 * `<p>User Type: …</p><p>Name: …</p><p>Email: …</p><p>Company: …</p>`.
 *
 * The message is treated as text: no HTML parser is involved, and every
 * returned value is plain text with markup removed. Callers still escape the
 * values before placing them in an email body.
 */
export function parseRegistrationMessage(message: string): RegistrationMessageFields {
  const texts = paragraphTexts(message);
  return {
    userType: fieldValue(texts, 'User Type:'),
    name: fieldValue(texts, 'Name:'),
    email: fieldValue(texts, 'Email:'),
    company: fieldValue(texts, 'Company:'),
  };
}
