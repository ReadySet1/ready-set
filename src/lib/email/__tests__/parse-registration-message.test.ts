import { parseRegistrationMessage } from '../parse-registration-message';

describe('parseRegistrationMessage', () => {
  it('reads the four fields from the sign-up notification format', () => {
    const message =
      '<p>User Type: vendor</p><p>Name: Vendor Co</p><p>Email: vendor@example.com</p><p>Company: Acme</p>';

    expect(parseRegistrationMessage(message)).toEqual({
      userType: 'vendor',
      name: 'Vendor Co',
      email: 'vendor@example.com',
      company: 'Acme',
    });
  });

  it('reads fields whose label is wrapped in inline tags', () => {
    const message =
      '<div><p><strong>User Type:</strong> client</p>\n<p><strong>Name:</strong> Ana Lopez</p></div>';

    expect(parseRegistrationMessage(message)).toMatchObject({
      userType: 'client',
      name: 'Ana Lopez',
    });
  });

  it('accepts attributes and mixed case on the paragraph tag', () => {
    const message = '<P class="row">Company: Tacos &amp; Co</P>';

    expect(parseRegistrationMessage(message).company).toBe('Tacos & Co');
  });

  it('leaves a field undefined when the message does not carry it', () => {
    expect(parseRegistrationMessage('I need catering for 40 people.')).toEqual({
      userType: undefined,
      name: undefined,
      email: undefined,
      company: undefined,
    });
  });

  it('reads each field from its own paragraph', () => {
    const message = '<p>Name: Ana</p><p>Company: Acme</p>';

    expect(parseRegistrationMessage(message).name).toBe('Ana');
  });

  it('returns text only, with nested markup removed', () => {
    const message = '<p>Name: <b>Ana</b><script>alert(1)</script></p>';

    expect(parseRegistrationMessage(message).name).toBe('Ana');
  });

  it('handles a long message of unclosed tags without failing', () => {
    const message = '<p>'.repeat(5000) + 'Name: Ana';

    expect(() => parseRegistrationMessage(message)).not.toThrow();
  });
});
