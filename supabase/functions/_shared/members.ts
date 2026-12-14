/**
 * Creating a membership, and the two things that creating one needs.
 *
 * This was admin-users' own, and the desk needs it too: a club's travel desk
 * invites its own people to the app, and an invitation that made a different
 * kind of member than the office's would be a second way for a membership to
 * come into being and a second thing to keep right. It is lifted here
 * unchanged so there is one.
 */

// E.164: + followed by 8-15 digits
export const isValidPhone = (phone: string) => /^\+[1-9]\d{7,14}$/.test(phone);

// Best-effort notification SMS via Twilio; failures are logged, never thrown
export const trySendSms = async (to: string, bodyText: string) => {
  const TWILIO_ACCOUNT_SID = Deno.env.get("TWILIO_ACCOUNT_SID");
  const TWILIO_AUTH_TOKEN = Deno.env.get("TWILIO_AUTH_TOKEN");
  const TWILIO_FROM = Deno.env.get("TWILIO_FROM");
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM || !to) return;
  try {
    const params = new URLSearchParams({ To: to, Body: bodyText });
    params.append(TWILIO_FROM.startsWith("MG") ? "MessagingServiceSid" : "From", TWILIO_FROM);
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${btoa(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`)}`,
        },
        body: params.toString(),
      }
    );
    if (!res.ok) console.error("Notification SMS failed:", res.status, await res.text());
  } catch (err) {
    console.error("Notification SMS failed:", err);
  }
};

export interface NewMember {
  fullName: string;
  email: string;
  phone: string;
  isDriver: boolean;
  invitedBy: string;
}

/**
 * Create a membership and welcome them.
 *
 * Shared by inviting someone directly and by approving an application they
 * sent in themselves, so an approved application becomes exactly the same
 * kind of member and the office never rekeys what the applicant typed.
 */
export const createMember = async (
  // deno-lint-ignore no-explicit-any
  admin: any,
  member: NewMember
): Promise<{ userId?: string; error?: string }> => {
    // Sign-in never uses this address; it only anchors the auth account
    // until the member provides their real email in their profile
    const authEmail = member.email || `member-${member.phone.replace(/\D/g, "")}@members.apexiavip.com`;

    // Create the member directly: sign-in is passwordless (code by SMS or
    // email), so nothing in onboarding depends on an email being delivered
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: authEmail,
      ...(member.phone ? { phone: member.phone, phone_confirm: true } : {}),
      email_confirm: true,
      user_metadata: { full_name: member.fullName },
    });
    if (createError) {
      const msg = createError.message?.includes("already")
        ? "A user with this phone or email already exists"
        : createError.message;
      return { error: msg ?? "Could not create that member" };
    }

    const userId = created.user.id;
    const { error: profileError } = await admin.from("profiles").insert({
      id: userId,
      full_name: member.fullName,
      email: member.email,
      phone: member.phone,
      status: "active",
      invited_by: member.invitedBy,
      is_driver: member.isDriver,
    });
    if (profileError) throw profileError;

    const { error: roleError } = await admin
      .from("user_roles")
      .insert({ user_id: userId, role: "member" });
    if (roleError) throw roleError;

    // Tell the new member they're in: welcome SMS when we have a mobile,
    // plus a welcome email when we have an address. Sign-in never depends
    // on either arriving.
    if (member.phone) {
      await trySendSms(
        member.phone,
        member.isDriver
          ? "APEXIA VIP: Your driver account is ready. Get the app at apexiavip.com/app and sign in with this mobile number - we will text you a code. No password needed."
          : "APEXIA VIP: Your membership is now active. Sign in with this mobile number at https://apexiavip.com/login - we will text you a secure access code. No password needed. The app is at apexiavip.com/app"
      );
    }

    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    if (RESEND_API_KEY && member.email) {
      try {
        await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${RESEND_API_KEY}`,
          },
          body: JSON.stringify({
            from: "Apexia VIP <info@apexiavip.com>",
            to: [member.email],
            subject: "Welcome to Apexia VIP",
            html: `
              <div style="font-family: 'Helvetica Neue', sans-serif; max-width: 520px; margin: 0 auto; background: #0a0a0a; color: #e0d5c4; padding: 48px 40px; text-align: center;">
                <p style="color: #b89b5e; font-size: 12px; text-transform: uppercase; letter-spacing: 0.3em; margin-bottom: 28px;">Apexia VIP</p>
                <p style="font-size: 20px; font-weight: 300; letter-spacing: 0.05em; margin-bottom: 20px;">Welcome, ${member.fullName.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>
                <p style="font-size: 14px; color: #8a8070; line-height: 1.7;">${
                  member.phone
                    ? `Your membership is now active. To sign in, simply visit the site, choose Members, and enter this mobile number ending ${member.phone.slice(-3)}. We will text you a secure access code. There is no password to remember.`
                    : `Your membership is now active. To sign in, simply visit the site, choose Members, select email sign-in and enter this email address. We will email you a secure access code. There is no password to remember.`
                }</p>
                <p style="margin: 32px 0;"><a href="https://apexiavip.com/login" style="color: #b89b5e; border: 1px solid #b89b5e; padding: 14px 36px; text-decoration: none; font-size: 12px; text-transform: uppercase; letter-spacing: 0.2em;">Member Sign In</a></p>
                <p style="font-size: 13px; color: #8a8070; line-height: 1.7; margin-bottom: 8px;">Apexia VIP is also on your phone, with live chauffeur tracking on the day.</p>
                <p style="margin: 0 0 32px 0; font-size: 12px; letter-spacing: 0.15em; text-transform: uppercase;">
                  <a href="https://apps.apple.com/gb/app/apexia-vip/id6799735654" style="color: #b89b5e; text-decoration: none;">App Store</a>
                  <span style="color: #4a4438; padding: 0 12px;">|</span>
                  <a href="https://play.google.com/store/apps/details?id=com.apexiavip.app" style="color: #b89b5e; text-decoration: none;">Google Play</a>
                </p>
                <p style="font-size: 11px; color: #8a8070;">All enquiries are handled with complete discretion.</p>
              </div>
            `,
          }),
        });
      } catch (emailError) {
        console.error("Welcome email failed (non-blocking):", emailError);
      }
    }

    return { userId };
};
