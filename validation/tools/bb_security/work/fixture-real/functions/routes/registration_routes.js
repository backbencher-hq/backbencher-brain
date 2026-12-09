/**
 * Registration Routes
 * 
 * Business registration submission and status endpoints
 * 
 * Last Updated: December 28, 2025 (Added duplicate rule submission prevention)
 */

const logger = require("firebase-functions/logger");
const { validateUrl, validateEmail, validatePhone, truncate, sanitizeText, MAX_LENGTHS } = require("../utils/input_validation");
const { successResponse, errorResponse } = require("../utils/api_response");
const { registrationSubmitLimiter } = require("../middleware/redis_rate_limiter");
// M6 #2360 — scripted-client gate on registration submission. Trusted first-party
// UA ("SampleApp/x.y.z") and real browsers pass; scripted clients are blocked.
const { createBotDetectionMiddleware } = require("../middleware/bot_detection");
const { authenticateUser } = require("../middleware/auth");
// #2607 (B1): single shared currency allowlist (registration/settings/stripe
// parity). Do NOT redefine currency lists inline here.
const { timezoneIdFromCoordinates } = require("../utils/timezone");
const { isSupportedCurrency } = require("../utils/currency_allowlist");
const { isLaunchReadyCurrency } = require("../utils/currency_readiness");

/**
 * Setup registration routes
 * @param {import('express').Express} app - Express app instance
 * @param {import('pg').Pool} pool - PostgreSQL connection pool
 * @param {import('firebase-admin').app.App} admin - Firebase Admin SDK instance
 */
const setupRegistrationRoutes = (app, pool, admin) => {

    /**
   * POST /business/registration/submit
   * Submit or save business registration (draft or pending)
   * Body: { businessId, ownerUid, name, category, contactEmail, submit, ... }
   */
    app.post("/business/registration/submit", createBotDetectionMiddleware({ blockBots: true }), registrationSubmitLimiter, authenticateUser, async (req, res) => {
        try {
            const uid = req.user.uid;

            const body = req.body || {};
            // Log the full incoming payload for debugging (without sensitive data)
            logger.info("[Registration] Incoming registration for user:", uid);
      
            // ============================================================================
            // SECURITY FIX (VULN-020): NEVER accept owner_uid from body - use token only
            // ============================================================================
            const businessId = body.business_id || body.businessId;
            const ownerUid = uid; // SECURITY: Always use authenticated UID, never from body
      
            // Warn if client tried to set a different owner_uid
            if ((body.owner_uid || body.ownerUid) && (body.owner_uid || body.ownerUid) !== uid) {
                logger.warn(`[SECURITY] User ${uid} attempted to set owner_uid to ${body.owner_uid || body.ownerUid}`);
            }
      
            // ============================================================================
            // SECURITY FIX (VULN-016, VULN-017): Validate and sanitize inputs
            // ============================================================================
            const name = truncate(sanitizeText(body.name), MAX_LENGTHS.name);
            if (!name) {
                return errorResponse(res, 400, "Business name is required", "VALIDATION_FAILED");
            }
      
            const category = truncate(body.category, MAX_LENGTHS.category) || "other";
            const description = truncate(sanitizeText(body.description), MAX_LENGTHS.description) || "";
      
            // Structured address fields
            const addressLine1 = truncate(body.address_line1, MAX_LENGTHS.address_line1) || "";
            const addressLine2 = truncate(body.address_line2, MAX_LENGTHS.address_line2) || "";
            const city = truncate(body.city, MAX_LENGTHS.city) || "";
            const state = truncate(body.state, MAX_LENGTHS.state) || "";
            const postalCode = truncate(body.postal_code, MAX_LENGTHS.postal_code) || "";
            const country = truncate(body.country, MAX_LENGTHS.country) || "";
            const countryCodeRaw = typeof body.country_code === "string"
                ? body.country_code.trim().toUpperCase()
                : "";
            const countryCode = countryCodeRaw || null;
            if (countryCode && !/^[A-Z]{2}$/.test(countryCode)) {
                return errorResponse(res, 400, "country_code must be a two-letter ISO code", "VALIDATION_FAILED");
            }
      
            // Combined address
            const address = truncate(
                body.address || [addressLine1, addressLine2, city, state, postalCode].filter(Boolean).join(", "),
                MAX_LENGTHS.address
            );
      
            // Contact info with validation (snake_case standard, camelCase for backward compatibility)
            const emailResult = validateEmail(body.contact_email || body.contactEmail);
            const contactEmail = emailResult.valid ? emailResult.sanitized : "";
            if (!emailResult.valid && (body.contact_email || body.contactEmail)) {
                logger.warn(`[Registration] Invalid contact_email for business ${businessId}: ${emailResult.error}`);
            }
      
            const phoneResult = validatePhone(body.contact_phone || body.contactPhone);
            const contactPhone = phoneResult.sanitized || truncate(body.contact_phone || body.contactPhone || "", MAX_LENGTHS.contact_phone);
      
            // Website URL validation
            const websiteResult = validateUrl(body.website, { allowHttp: true });
            const website = websiteResult.valid ? websiteResult.sanitized : "";
            if (!websiteResult.valid && body.website) {
                logger.warn(`[Registration] Invalid website URL for business ${businessId}: ${websiteResult.error}`);
            }
      
            // Logo URL validation (VULN-016)
            const logoResult = validateUrl(body.logo_url || body.logoUrl);
            const logoUrl = logoResult.valid ? logoResult.sanitized : "";
            if (!logoResult.valid && (body.logo_url || body.logoUrl)) {
                logger.warn(`[Registration] Invalid logo_url for business ${businessId}: ${logoResult.error}`);
            }
      
            // License image URL validation
            const licenseUrlResult = validateUrl(
                body.verification_docs?.license_image_url || body.license_image_url || body.licenseImageUrl
            );
            const licenseImageUrl = licenseUrlResult.valid ? licenseUrlResult.sanitized : "";
      
            const licenseNumber = truncate(
                body.verification_docs?.license_number || body.license_number || body.licenseNumber || "",
                MAX_LENGTHS.short_text
            );
      
            const submit = !!body.submit;

            // Capture form data for admin visibility (snake_case standard)
            const completeFormData = {
                name,
                category,
                description,
                contact_email: contactEmail,
                contact_phone: contactPhone,
                website,
                owner_name: body.owner_name || "",
                owner_email: body.owner_email || "",
                owner_phone: body.owner_phone || "",
                address,
                address_line1: addressLine1,
                address_line2: addressLine2,
                city,
                state,
                postal_code: postalCode,
                country,
                country_code: countryCode,
                logo_url: logoUrl,
                license_image_url: licenseImageUrl,
                license_number: licenseNumber,
                verification_docs: body.verification_docs || {},
            };

            const submissionMetadata = {
                // All form data under 'complete_form_data' for admin screen
                complete_form_data: completeFormData,
                // Metadata
                submission_timestamp: body.submission_timestamp || new Date().toISOString(),
                app_version: body.app_version || "unknown",
                form_version: body.form_version || "1.0",
                user_agent: req.headers["user-agent"] || "",
                ip_address: req.ip || req.socket?.remoteAddress || "",
                // Environment data from nested submission_metadata
                environment: body?.submission_metadata?.environment || body.environment || null,
            };
            // Log the constructed submissionMetadata for debugging
            logger.info("[DEBUG] Constructed submissionMetadata with complete_form_data");

            if (!businessId || !ownerUid || !name) {
                logger.error("❌ [API] Business registration: Missing required fields");
                return errorResponse(res, 400, "Missing required fields: businessId, ownerUid, name", "VALIDATION_FAILED");
            }

            // SECURITY FIX: Never accept status from client body - prevents status injection
            // (e.g., attacker setting status='approved' to bypass admin review)
            const status = submit ? "pending" : "draft";
            logger.info(`📤 [API] Submitting business registration: businessId=${businessId}, name=${name}, submit=${submit}, status=${status}`);
      
            // Read location from Flutter client (geocoded address or GPS)
            const derivedLatitude = body.derived_latitude || body.derivedLatitude || body.business_latitude || null;
            const derivedLongitude = body.derived_longitude || body.derivedLongitude || body.business_longitude || null;
            const derivedCity = body.city || body.derived_city || null;
            const derivedCountry = body.country || body.derived_country || null;
            const derivedLocationSource = body.derived_location_source || body.location_source || "geocoded";
            const timezoneId = timezoneIdFromCoordinates(
                derivedLatitude,
                derivedLongitude
            );
            const requestedTimezoneOffset = Number(body.timezone_offset);
            const timezoneOffset = Number.isInteger(requestedTimezoneOffset) &&
                requestedTimezoneOffset >= -12 && requestedTimezoneOffset <= 14
                ? requestedTimezoneOffset
                : null;

            // #2560: business currency is captured at registration so a business
            // can never be created without one (owner: "business user must set
            // currency otherwise they can't proceed"). Drafts may omit it; final
            // submission requires a supported ISO 4217 code.
            // #2607 (B1): shared allowlist — single source of truth with
            // business settings + stripe_service; no inline currency lists.
            const baseCurrencyRaw = (body.base_currency ?? body.baseCurrency ?? "").toString().trim().toUpperCase();
            if (baseCurrencyRaw && !isSupportedCurrency(baseCurrencyRaw)) {
                return errorResponse(res, 400, `Unsupported base_currency: ${baseCurrencyRaw}`, "VALIDATION_FAILED");
            }
            const baseCurrency = baseCurrencyRaw || null;
            if (submit && !baseCurrency) {
                logger.error("❌ [API] Business registration: currency required for submission");
                return errorResponse(res, 400, "Business currency must be set before submitting", "CURRENCY_REQUIRED");
            }
            if (submit && baseCurrency && !isLaunchReadyCurrency(baseCurrency)) {
                logger.error(`❌ [API] Business registration: currency is not launch-ready (${baseCurrency})`);
                return errorResponse(
                    res,
                    400,
                    `Business currency ${baseCurrency} is not currently enabled for marketplace payments`,
                    "CURRENCY_NOT_LAUNCH_READY"
                );
            }
            if (submit && !countryCode) {
                logger.error("❌ [API] Business registration: country_code required for submission");
                return errorResponse(res, 400, "Business country code must be set before submitting", "COUNTRY_REQUIRED");
            }

            logger.info(`📍 [Registration] Location: lat=${derivedLatitude}, lng=${derivedLongitude}, city=${derivedCity}, country=${derivedCountry}`);
      
            // Use transaction to ensure business data updates are atomic
            const client = await pool.connect();
            try {
                await client.query("BEGIN");

                // ============================================================================
                // SECURITY FIX: Prevent business hijacking via upsert
                // If business_id already exists with a DIFFERENT owner, reject the request.
                // Without this, an attacker who guesses a business_id could overwrite ownership.
                // ============================================================================
                const existingBusiness = await client.query(
                    "SELECT owner_uid, status, moderation_hold, is_deleted FROM business_profiles WHERE business_id = $1",
                    [businessId]
                );
                if (existingBusiness.rowCount > 0 && existingBusiness.rows[0].owner_uid !== ownerUid) {
                    await client.query("ROLLBACK");
                    // Don't release here — finally block handles it
                    logger.warn(`[SECURITY] User ${ownerUid} attempted to overwrite business ${businessId} owned by ${existingBusiness.rows[0].owner_uid}`);
                    return errorResponse(res, 403, "Forbidden - You do not own this business", "FORBIDDEN");
                }

                // SECURITY FIX: the owner guard above stops a DIFFERENT user from
                // taking the row, but it says nothing about what an owner may do to
                // their OWN live business. The upsert below writes `status` straight
                // from the request, so an owner of an `approved` (or a
                // moderation-held) business could POST here with submit:false and
                // silently demote it to `draft` — taking a live, already-published
                // business out of every discovery query, with no audit row. Replay
                // the request or script it and the business simply disappears.
                //
                // Registration may only create a business, or update one the owner
                // is still working on. Only `draft` and `rejected` are editable
                // (mirrors BusinessSummary.canEdit on the client, which until now
                // was the ONLY thing enforcing it).
                if (existingBusiness.rowCount > 0) {
                    const current = existingBusiness.rows[0];
                    // A soft-deleted business must be revived through
                    // POST /api/business/:businessId/restore, which re-runs the
                    // money gates. Letting registration silently flip
                    // is_deleted back to FALSE would be a bypass of those gates —
                    // and the status guard above already blocks it, since
                    // soft-delete always writes status='closed'. This turns that
                    // opaque 403 into a message the owner can act on.
                    if (current.is_deleted === true) {
                        await client.query("ROLLBACK");
                        logger.warn(
                            `[SECURITY] User ${ownerUid} attempted to re-register soft-deleted business ${businessId}`
                        );
                        return errorResponse(
                            res,
                            409,
                            "This business has been deleted. Restore it instead of registering again.",
                            "BUSINESS_DELETED"
                        );
                    }
                    const canEditStatus = current.status === "draft" || current.status === "rejected";
                    if (!canEditStatus) {
                        await client.query("ROLLBACK");
                        logger.warn(
                            `[SECURITY] User ${ownerUid} attempted to rewrite registration for business ${businessId} in status '${current.status}'`
                        );
                        return errorResponse(
                            res,
                            403,
                            `This business is ${current.status} and can no longer be edited through registration`,
                            "STATUS_NOT_EDITABLE"
                        );
                    }
                    if (current.moderation_hold === true) {
                        await client.query("ROLLBACK");
                        logger.warn(
                            `[SECURITY] User ${ownerUid} attempted to rewrite moderation-held business ${businessId}`
                        );
                        return errorResponse(
                            res,
                            403,
                            "This business is under review by SampleApp and cannot be edited",
                            "MODERATION_HOLD"
                        );
                    }
                }
        
                // Persist the display country and its ISO code separately. Stripe
                // onboarding must use the code, never the human-readable name.
                const upsert = `
          INSERT INTO business_profiles (
            business_id, owner_uid, name, category, description, logo_url,
            contact_email, contact_phone, website,
            address, address_line1, address_line2, city, state, postal_code, country, country_code,
            submission_metadata, status,
            derived_latitude, derived_longitude, derived_city, derived_country, derived_location_source,
             timezone_offset, timezone_id, base_currency,
             updated_at
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,$20,$21,$22,$23,$24,$25,$26,$27,NOW()
          )
          ON CONFLICT (business_id) DO UPDATE SET
            name = EXCLUDED.name,
            category = EXCLUDED.category,
            description = EXCLUDED.description,
            logo_url = EXCLUDED.logo_url,
            contact_email = EXCLUDED.contact_email,
            contact_phone = EXCLUDED.contact_phone,
            website = EXCLUDED.website,
            address = EXCLUDED.address,
            address_line1 = EXCLUDED.address_line1,
            address_line2 = EXCLUDED.address_line2,
            city = EXCLUDED.city,
            state = EXCLUDED.state,
            postal_code = EXCLUDED.postal_code,
            country = EXCLUDED.country,
            country_code = COALESCE(EXCLUDED.country_code, business_profiles.country_code),
            submission_metadata = EXCLUDED.submission_metadata,
            status = EXCLUDED.status,
            derived_latitude = EXCLUDED.derived_latitude,
            derived_longitude = EXCLUDED.derived_longitude,
            derived_city = EXCLUDED.derived_city,
            derived_country = EXCLUDED.derived_country,
            derived_location_source = EXCLUDED.derived_location_source,
             timezone_offset = EXCLUDED.timezone_offset,
             timezone_id = COALESCE(EXCLUDED.timezone_id, business_profiles.timezone_id),
             base_currency = COALESCE(EXCLUDED.base_currency, business_profiles.base_currency),
            updated_at = NOW()
        `;
                const params = [
                    businessId, ownerUid, name, category, description, logoUrl,
                    contactEmail, contactPhone, website,
                    address, addressLine1, addressLine2, city, state, postalCode, country, countryCode,
                    JSON.stringify(submissionMetadata), status,
                    derivedLatitude, derivedLongitude, derivedCity, derivedCountry, derivedLocationSource,
                     timezoneOffset, timezoneId, baseCurrency,
                ];
                await client.query(upsert, params);
        
                // RMS-removed: business_rules table dropped — rule status updates skipped

                await client.query("COMMIT");
                logger.info(`✅ [Registration] Business ${businessId} committed successfully`);
        
                // Send FCM notification to admins when business submitted for approval (Issue #743)
                if (status === "pending") {
                    try {
                        await admin.messaging().send({
                            topic: "admin_registrations",
                            notification: {
                                title: "📋 New Business Pending",
                                body: `${name} submitted for approval.`,
                            },
                            data: {
                                type: "new_business_pending",
                                business_id: businessId,
                                business_name: name,
                                category: category || "other",
                                owner_uid: ownerUid,
                            },
                        });
                        logger.info(`✅ [FCM] Sent new_business_pending notification to admins for ${businessId}`);
                    } catch (fcmError) {
                        // Log but don't fail registration if notification fails
                        logger.warn(`⚠️ [FCM] Failed to send admin notification: ${fcmError.message}`);
                    }
                }
        
                return res.status(200).json({ success: true, business_id: businessId, status });
            } catch (txError) {
                await client.query("ROLLBACK");
                logger.error("❌ [Registration] Transaction rolled back:", txError);
                throw txError;
            } finally {
                client.release();
            }
        } catch (error) {
            logger.error("❌ [API] Registration submit error:", error);
            return errorResponse(res, 500, "Registration submit failed", "INTERNAL");
        }
    });

    /**
   * GET /business/registration/status
   * Get registration status by businessId or ownerUid
   * Query params: businessId (optional), ownerUid (optional)
   * REQUIRES: Firebase auth token (returns only businesses owned by authenticated user)
   */
    app.get("/business/registration/status", authenticateUser, async (req, res) => {
        try {
            const authenticatedUid = req.user.uid;

            const { businessId, ownerUid } = req.query;
      
            // SECURITY: If ownerUid is provided, it must match the authenticated user
            if (ownerUid && ownerUid !== authenticatedUid) {
                logger.warn(`[SECURITY] User ${authenticatedUid} attempted to query status for ownerUid ${ownerUid}`);
                return errorResponse(res, 403, "Forbidden - Cannot query other users' businesses", "FORBIDDEN");
            }
      
            if (!businessId && !ownerUid) {
                return errorResponse(res, 400, "Missing businessId or ownerUid parameter", "VALIDATION_FAILED");
            }
      
            let r;
      
            // Priority 1: Query by businessId (most specific) — scoped to authenticated user
            if (businessId) {
                logger.info(`📊 [API] Querying by businessId: ${businessId} for user: ${authenticatedUid}`);
                r = await pool.query(
                    "SELECT business_id, owner_uid, name, status, admin_notes, created_at, updated_at FROM business_profiles WHERE business_id = $1 AND owner_uid = $2",
                    [businessId, authenticatedUid]
                );
            }
      
            // Priority 2: Query by ownerUid (get most recent business for authenticated user)
            if ((!r || r.rowCount === 0) && !businessId) {
                logger.info(`📊 [API] Querying by ownerUid: ${authenticatedUid}`);
                r = await pool.query(
                    "SELECT business_id, owner_uid, name, status, admin_notes, created_at, updated_at FROM business_profiles WHERE owner_uid = $1 ORDER BY updated_at DESC LIMIT 1",
                    [authenticatedUid]
                );
            }
      
            logger.info(`📊 [API] Query result - rowCount: ${r?.rowCount || 0}`);
      
            if (!r || r.rowCount === 0) {
                return errorResponse(res, 404, "Not found", "NOT_FOUND");
            }
      
            return res.json({ success: true, profile: r.rows[0] });
        } catch (error) {
            logger.error("Registration status error:", error);
            return errorResponse(res, 500, "Status failed", "INTERNAL");
        }
    });

};

module.exports = { setupRegistrationRoutes };
