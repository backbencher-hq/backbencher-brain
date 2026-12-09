/**
 * Content CRUD Routes
 *
 * Author: Muhammad Ishaq Khan
 * Created: 2026
 * Last Updated: August 26, 2026
 *
 * GET  /api/businesses/:businessId/content           — List content (dual-mode: owner vs public)
 * GET  /api/businesses/:businessId/content/:contentId — Get single content by ID
 * POST /api/businesses/:businessId/content           — Create and publish new content
 * PUT  /api/businesses/:businessId/content/:contentId — Update existing content
 * DELETE /api/businesses/:businessId/content/:contentId — Soft-delete content
 */

"use strict";

const logger = require("firebase-functions/logger");
const { verifyBusinessOwnership, triggerTranslation } = require("./content_helpers");
const { validateContentInventory, validatePromotionDestination } = require("./content_validation");
const { ensureContentNotification } = require("../../services/content_notification_service");
const { resolveLocalizedContent, resolveContentWithInventory, buildInventoryMap } = require("../../utils/content_localization");
const { successResponse, errorResponse } = require("../../utils/api_response");
const { authenticateUser, optionalAuth } = require("../../middleware/auth");

/**
 * Register content CRUD routes on the Express app.
 *
 * @param {Express} app - Express app instance
 * @param {Pool} pool - PostgreSQL connection pool
 * @param {Admin} admin - Firebase Admin SDK instance
 * @param {EMSService} emsService - EMS service for station sync
 */
function setupCrudRoutes(app, pool, admin, emsService) {
    // ── Column list shared by GET list and GET by ID ──────────────────────────
    const CONTENT_COLUMNS = `
    id, content_id, business_id, owner_uid, content_type, category_type,
    title, description, primary_language, translations, content_data,
    media_urls, thumbnail_url, base_currency, price_range,
    is_always_available, available_days, available_time_start, available_time_end,
    schedule_rules, interaction_config, is_active,
    version, previous_version_id, view_count, interaction_count, purchase_count,
    last_viewed_at, created_at, updated_at, published_at, expires_at,
    notification_config,
    target_languages, translation_status, translation_provider, translated_at, translation_error
  `;

    /**
   * GET /api/businesses/:businessId/content
   * Get content for a specific business.
   *
   * DUAL-MODE ACCESS:
   * - Authenticated owner: sees ALL content (including inactive/drafts)
   * - Authenticated non-owner OR unauthenticated: sees only active (published) content
   */
    app.get("/api/businesses/:businessId/content", optionalAuth, async (req, res) => {
        try {
            const { businessId } = req.params;

            // Optional auth for read access: owner sees all, public sees published only
            let isOwner = false;
            if (req.user) {
                try {
                    const verification = await verifyBusinessOwnership(pool, businessId, req.user.uid);
                    isOwner = verification.valid;
                } catch (authError) {
                    // Ownership check failure — treat as public read (not an error for GET)
                }
            }

            // Verify business exists
            const bizCheck = await pool.query(
                "SELECT business_id FROM business_profiles WHERE business_id = $1",
                [businessId],
            );
            if (bizCheck.rows.length === 0) {
                return errorResponse(res, 404, "business_not_found", "INTERNAL", { message: "Business not found" });
            }

            // Owners see drafts and expired rows for management; public reads
            // must never expose content after expires_at even before the daily
            // cleanup cron runs.
            const activeFilter = isOwner
                ? ""
                : "AND is_active = TRUE AND (expires_at IS NULL OR expires_at > NOW()) " +
                  "AND COALESCE(translation_status, 'none') NOT IN ('partial', 'failed')";

            // Pagination parameters (default: 50 items, max: 200)
            const limit = Math.min(parseInt(req.query.limit) || 50, 200);
            const offset = Math.max(parseInt(req.query.offset) || 0, 0);

            // Optional language filter (?has_language=xx): only return content that
            // either has the language as its primary_language OR has it in the
            // translations JSONB. Pushes the filter to the DB instead of fetching
            // everything and filtering client-side.
            const langParam = req.query.has_language
                ? String(req.query.has_language).toLowerCase()
                : null;
            const languageFilter = langParam
                ? "AND (primary_language = $4 OR translations ? $4)"
                : "";

            const query = `
        SELECT ${CONTENT_COLUMNS}
        FROM business_content
        WHERE business_id = $1 AND is_deleted = FALSE ${activeFilter} ${languageFilter}
        ORDER BY created_at DESC
        LIMIT $2 OFFSET $3
      `;

            const queryParams = langParam
                ? [businessId, limit, offset, langParam]
                : [businessId, limit, offset];
            const result = await pool.query(query, queryParams);

            // Resolve localized + live inventory content
            const userLang = req.query.lang;
            const lang = (userLang || "en").toLowerCase();

            // Batch-collect all inventory_item_ids across all rows to avoid N+1.
            // Previously each row triggered its own SELECT — now one query covers all.
            const allInvIds = new Set();
            for (const row of result.rows) {
                const ids = row.content_data?.inventory_item_ids;
                if (Array.isArray(ids)) {
                    for (const id of ids) allInvIds.add(id);
                }
            }
            const inventoryMap = await buildInventoryMap(pool, [...allInvIds], lang, businessId);

            const resolvedRows = await Promise.all(result.rows.map(async (row) => {
                const resolved = userLang
                    ? resolveLocalizedContent({
                        translations: row.translations,
                        primaryTitle: row.title,
                        primaryBody: row.description,
                        primaryContentData: row.content_data,
                        userAppLanguage: userLang,
                    })
                    : { title: row.title, body: row.description, contentData: row.content_data, matchedLanguage: "primary" };
                const resolvedContentData = await resolveContentWithInventory({
                    pool,
                    contentData: resolved.contentData,
                    userAppLanguage: userLang || "en",
                    inventoryMap,
                });
                return {
                    ...row,
                    resolved_title: resolved.title,
                    resolved_description: resolved.body,
                    resolved_content_data: resolvedContentData,
                    resolved_language: resolved.matchedLanguage,
                };
            }));

            // Get total count for pagination completeness
            const countQuery = `
        SELECT COUNT(*) as total
        FROM business_content
        WHERE business_id = $1 AND is_deleted = FALSE ${activeFilter} ${languageFilter}
      `;
            const countParams = langParam ? [businessId, langParam] : [businessId];
            const countResult = await pool.query(countQuery, countParams);
            const totalCount = parseInt(countResult.rows[0].total, 10);

            return res.status(200).json({
                success: true,
                content: resolvedRows,
                pagination: { limit, offset, count: result.rows.length, total_count: totalCount },
            });
        } catch (error) {
            logger.error("[API] Get content error:", error);
            return errorResponse(res, 500, "Failed to fetch content", "INTERNAL");
        }
    });

    /**
   * GET /api/businesses/:businessId/content/:contentId
   * Get specific content by ID.
   */
    app.get("/api/businesses/:businessId/content/:contentId", authenticateUser, async (req, res) => {
        try {
            const { businessId, contentId } = req.params;

            // Verify business ownership
            const verification = await verifyBusinessOwnership(pool, businessId, req.user.uid);
            if (!verification.valid) {
                return res.status(verification.statusCode).json({
                    error: verification.error,
                    message: verification.message,
                });
            }

            const query = `
        SELECT ${CONTENT_COLUMNS}
        FROM business_content
        WHERE business_id = $1 AND content_id = $2 AND is_deleted = FALSE
      `;

            const result = await pool.query(query, [businessId, contentId]);

            if (result.rowCount === 0) {
                return errorResponse(res, 404, "Content not found", "NOT_FOUND");
            }

            const row = result.rows[0];

            // Resolve localized content if ?lang=xx is provided.
            const userLang = req.query.lang;
            const lang = (userLang || "en").toLowerCase();
            const resolved = userLang
                ? resolveLocalizedContent({
                    translations: row.translations,
                    primaryTitle: row.title,
                    primaryBody: row.description,
                    primaryContentData: row.content_data,
                    userAppLanguage: userLang,
                })
                : {
                    title: row.title,
                    body: row.description,
                    contentData: row.content_data,
                    matchedLanguage: "primary",
                };

            // #2554: mirror the list path — resolve inventory_item_ids into
            // displayable categories/items so the single-content response
            // carries the same resolved_content_data contract the customer
            // UI now consumes.
            const resolvedContentData = await resolveContentWithInventory({
                pool,
                businessId,
                contentData: resolved.contentData,
                userAppLanguage: lang,
            });

            return res.status(200).json({
                success: true,
                content: {
                    ...row,
                    resolved_title: resolved.title,
                    resolved_description: resolved.body,
                    resolved_content_data: resolvedContentData,
                    resolved_language: resolved.matchedLanguage,
                },
            });
        } catch (error) {
            logger.error("[API] Get content by ID error:", error);
            return errorResponse(res, 500, "Failed to fetch content", "INTERNAL");
        }
    });

    /**
   * POST /api/businesses/:businessId/content
   * Create and publish new content (instant publishing — no admin approval!).
   */
    app.post("/api/businesses/:businessId/content", authenticateUser, async (req, res) => {
        try {
            const { businessId } = req.params;

            // Accept both snake_case (standard) and camelCase (backward compatibility)
            const body = req.body;
            const contentId = body.content_id || body.contentId;
            const contentType = body.content_type || body.contentType;
            const categoryType = body.category_type || body.categoryType;
            const title = body.title;
            const description = body.description;
            const primaryLanguage = body.primary_language || body.primaryLanguage || "en";
            // `translations` is SERVER-OWNED. The column is written only by the
            // metered translation pipeline (content_helpers/translation routes),
            // which records every billed character in the FMS ledger. Accepting
            // it from the client let a caller persist provider-quality
            // translations with no quota check and no ledger row, so the body
            // value is ignored and the column starts empty.
            const translations = {};
            const targetLanguages = body.target_languages !== undefined
                ? body.target_languages
                : body.targetLanguages; // Issue #637
            const contentData = body.content_data || body.contentData;
            const mediaUrls = body.media_urls || body.mediaUrls || [];
            const thumbnailUrl = body.thumbnail_url || body.thumbnailUrl;
            let baseCurrency = body.base_currency || body.baseCurrency || null;
            const priceRange = body.price_range || body.priceRange;
            const isAlwaysAvailable = body.is_always_available !== undefined ? body.is_always_available : (body.isAlwaysAvailable !== undefined ? body.isAlwaysAvailable : true);
            const availableDays = body.available_days || body.availableDays;
            const availableTimeStart = body.available_time_start || body.availableTimeStart;
            const availableTimeEnd = body.available_time_end || body.availableTimeEnd;
            const scheduleRules = body.schedule_rules || body.scheduleRules;
            const interactionConfig = body.interaction_config || body.interactionConfig || {};
            const isActive = body.is_active !== undefined ? body.is_active : (body.isActive !== undefined ? body.isActive : true);
            const expiresAt = body.expires_at || body.expiresAt || null;

            // A future timestamp is a schedule only when the client explicitly
            // submitted an inactive row. An active row means "publish now";
            // this prevents client/server clock skew from misclassifying it.
            const publishedAt = body.published_at || body.publishedAt || null;

            // Notification config for auto-blast on publish (CMS → NMS pipeline).
            const notificationConfig = body.notification_config || body.notificationConfig || null;

            let resolvedIsActive = isActive;
            let resolvedPublishedAt = publishedAt;
            if (publishedAt && new Date(publishedAt) > new Date() && isActive === false) {
                resolvedIsActive = false;
            } else if (isActive === false) {
                resolvedPublishedAt = null;
            } else {
                resolvedPublishedAt = new Date().toISOString();
                resolvedIsActive = true;
            }

            // Validate required fields
            if (!contentId || !contentType || !title || !contentData) {
                return errorResponse(res, 400, "Missing required fields: content_id/contentId, content_type/contentType, title, content_data/contentData", "VALIDATION_FAILED");
            }

            // Verify business ownership

            // Verify business ownership
            const verification = await verifyBusinessOwnership(pool, businessId, req.user.uid);
            if (!verification.valid) {
                return res.status(verification.statusCode).json({
                    error: verification.error,
                    message: verification.message,
                });
            }

            // A promotion's link is refused here whatever its active state: a
            // bad value stored on a draft is a bad value the next publish would
            // carry straight onto a public page (#2978).
            const destinationValidation = validatePromotionDestination(contentType, contentData);
            if (!destinationValidation.valid) {
                return errorResponse(
                    res,
                    400,
                    destinationValidation.error,
                    "VALIDATION_FAILED",
                    { message: destinationValidation.message },
                );
            }

            const menuValidation = resolvedIsActive
                ? await validateContentInventory(pool, businessId, contentType, contentData)
                : { valid: true };
            if (!menuValidation.valid) {
                return errorResponse(
                    res,
                    400,
                    menuValidation.error,
                    "VALIDATION_FAILED",
                    { message: menuValidation.message },
                );
            }

            // Default content currency to business profile currency if not explicitly set or mismatched.
            // Content base_currency is informational — inventory item currencies are authoritative.
            const businessBaseCurrency = (verification.business && verification.business.base_currency) || null;
            if (businessBaseCurrency) {
                const requestedCurrency = baseCurrency?.trim().toUpperCase();
                const authoritativeCurrency = businessBaseCurrency.trim().toUpperCase();
                if (requestedCurrency && requestedCurrency !== authoritativeCurrency) {
                    return errorResponse(res, 400, `Currency ${requestedCurrency} does not match business currency ${authoritativeCurrency}.`, "CURRENCY_MISMATCH");
                }
                baseCurrency = authoritativeCurrency;
            } else {
                baseCurrency = baseCurrency?.trim().toUpperCase() || "USD";
            }

            const insertQuery = `
        INSERT INTO business_content (
          content_id, business_id, owner_uid, content_type, category_type,
          title, description, primary_language, translations, target_languages,
          content_data, media_urls, thumbnail_url, base_currency, price_range,
          is_always_available, available_days, available_time_start, available_time_end,
          schedule_rules, interaction_config, is_active, expires_at,
          notification_config, published_at, version, translation_status,
          created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, 1, $26, NOW(), NOW()
        )
        RETURNING content_id, created_at, published_at, is_active, translation_status, target_languages
      `;

            const hasTargetLanguages = Array.isArray(targetLanguages) && targetLanguages.length > 0;
            const translationStatus = hasTargetLanguages ? "pending" : "none";

            const params = [
                contentId, businessId, req.user.uid, contentType, categoryType,
                title, description, primaryLanguage, JSON.stringify(translations),
                targetLanguages || [], // Issue #637
                JSON.stringify(contentData), mediaUrls, thumbnailUrl, baseCurrency || "USD", priceRange,
                isAlwaysAvailable, availableDays, availableTimeStart, availableTimeEnd,
                scheduleRules ? JSON.stringify(scheduleRules) : null,
                JSON.stringify(interactionConfig),
                resolvedIsActive, expiresAt,
                notificationConfig ? JSON.stringify(notificationConfig) : null,
                resolvedPublishedAt,
                translationStatus,
            ];

            const result = await pool.query(insertQuery, params);

            logger.info(`[API] Content created and published: ${contentId} for business ${businessId}`);

            // Trigger async translation if target_languages provided (Issue #637)
            if (targetLanguages && Array.isArray(targetLanguages) && targetLanguages.length > 0) {
                triggerTranslation(pool, contentId, businessId, {
                    title,
                    description,
                    content_data: contentData,
                }, primaryLanguage, targetLanguages, req.user.uid).catch(error => {
                    logger.error(`Auto-translation failed for content ${contentId}:`, error);
                });
                logger.info(`Translation triggered for ${targetLanguages.length} languages`);
            }

            // Auto-sync preparation stations from content (Issue #1262)
            // Fire-and-forget: sync failures must NOT block content save
            emsService.syncStationsFromContent(businessId).catch(error => {
                logger.error(`Station sync failed for business ${businessId}:`, error);
            });

            // ── NMS Pipeline: Create business_notifications row + broadcast ──
            const isPublishedNow = resolvedIsActive === true;
            if (notificationConfig && notificationConfig.enabled === true) {
                // Fire-and-forget: content is already saved, notification failure
                // must not delay the HTTP response to the business owner.
                _createContentNotification({
                    pool,
                    businessId,
                    uid: req.user.uid,
                    contentId,
                    title,
                    description,
                    notificationConfig,
                    publishedAt: resolvedPublishedAt,
                    expiresAt,
                    isPublishedNow,
                });
            }

            return res.status(201).json({
                success: true,
                content_id: result.rows[0].content_id,
                created_at: result.rows[0].created_at,
                published_at: result.rows[0].published_at,
                translation_status: result.rows[0].translation_status,
                target_languages: result.rows[0].target_languages || [],
                message: "Content created and published successfully",
            });
        } catch (error) {
            logger.error("[API] Create content error:", error);

            // Handle duplicate content_id
            if (error.code === "23505") {
                return errorResponse(res, 409, "Content with this ID already exists", "INTERNAL", "Internal error",
                );
            }

            return errorResponse(res, 500, "Failed to create content", "INTERNAL", "Internal error",
            );
        }
    });

    /**
   * PUT /api/businesses/:businessId/content/:contentId
   * Update existing content.
   */
    app.put("/api/businesses/:businessId/content/:contentId", authenticateUser, async (req, res) => {
        try {
            const { businessId, contentId } = req.params;

            // Accept both snake_case and camelCase (backward compatibility)
            const body = req.body;
            const contentType = body.content_type || body.contentType;
            const categoryType = body.category_type || body.categoryType;
            const title = body.title;
            const description = body.description;
            const primaryLanguage = body.primary_language || body.primaryLanguage;
            // `translations` is SERVER-OWNED — not accepted from the client.
            // See the POST handler: the column is only written by the metered
            // translation pipeline, so a read-modify-write from the app cannot
            // rewrite it and no unmetered path exists.
            const targetLanguages = body.target_languages !== undefined
                ? body.target_languages
                : body.targetLanguages; // Issue #637
            const contentData = body.content_data !== undefined ? body.content_data : body.contentData;
            const mediaUrls = body.media_urls !== undefined ? body.media_urls : body.mediaUrls;
            const thumbnailUrl = body.thumbnail_url !== undefined ? body.thumbnail_url : body.thumbnailUrl;
            const baseCurrency = body.base_currency !== undefined ? body.base_currency : body.baseCurrency;
            const priceRange = body.price_range !== undefined ? body.price_range : body.priceRange;
            const isAlwaysAvailable = body.is_always_available !== undefined ? body.is_always_available : body.isAlwaysAvailable;
            const availableDays = body.available_days !== undefined ? body.available_days : body.availableDays;
            const availableTimeStart = body.available_time_start !== undefined ? body.available_time_start : body.availableTimeStart;
            const availableTimeEnd = body.available_time_end !== undefined ? body.available_time_end : body.availableTimeEnd;
            const scheduleRules = body.schedule_rules !== undefined ? body.schedule_rules : body.scheduleRules;
            const interactionConfig = body.interaction_config !== undefined ? body.interaction_config : body.interactionConfig;
            const isActive = body.is_active !== undefined ? body.is_active : body.isActive;
            const expiresAt = body.expires_at !== undefined ? body.expires_at : body.expiresAt;

            // Content scheduling (mirrors POST logic). Detect the key's PRESENCE so an
            // explicit published_at: null (saving as draft / unpublish) is honored —
            // a plain `||` would collapse null to undefined and skip the update.
            const publishedAtProvided = body.published_at !== undefined || body.publishedAt !== undefined;
            const publishedAt = publishedAtProvided
                ? (body.published_at !== undefined ? body.published_at : body.publishedAt)
                : undefined;

            // Notification config for auto-blast on publish (CMS → NMS pipeline)
            const notificationConfig = body.notification_config || body.notificationConfig;

            // Resolve is_active and published_at from scheduling context. A
            // future timestamp is a schedule only when the client explicitly
            // submits is_active=false; an active row means publish now even if
            // its device clock is ahead of the server.
            let resolvedIsActive = isActive;
            let resolvedPublishedAt = publishedAt;
            if (publishedAtProvided) {
                if (publishedAt && new Date(publishedAt) > new Date() && isActive === false) {
                    // Scheduled for the future: stays inactive until the cron activates it.
                    resolvedIsActive = false;
                } else if (publishedAt) {
                    // Publishing now. Stamp server time so client clock skew cannot
                    // leave an active row with a future published_at timestamp.
                    resolvedIsActive = isActive !== undefined ? isActive : true;
                    resolvedPublishedAt = resolvedIsActive ? new Date().toISOString() : null;
                } else {
                    // Explicit null → draft/unpublished: clear published_at and deactivate.
                    resolvedPublishedAt = null;
                    resolvedIsActive = false;
                }
            }

            // Verify business ownership
            const verification = await verifyBusinessOwnership(pool, businessId, req.user.uid);
            if (!verification.valid) {
                return res.status(verification.statusCode).json({
                    error: verification.error,
                    message: verification.message,
                });
            }

            const destinationValidation = validatePromotionDestination(contentType, contentData);
            if (!destinationValidation.valid) {
                return errorResponse(
                    res,
                    400,
                    destinationValidation.error,
                    "VALIDATION_FAILED",
                    { message: destinationValidation.message },
                );
            }

            if (resolvedIsActive === true) {
                const existingResult = await pool.query(
                    `SELECT content_type, content_data
                     FROM business_content
                     WHERE business_id = $1 AND content_id = $2 AND is_deleted = FALSE`,
                    [businessId, contentId],
                );
                if (existingResult.rowCount === 0) {
                    return errorResponse(res, 404, "Content not found", "NOT_FOUND");
                }
                const existingContent = existingResult.rows[0];
                const menuValidation = await validateContentInventory(
                    pool,
                    businessId,
                    contentType ?? existingContent.content_type,
                    contentData ?? existingContent.content_data,
                );
                if (!menuValidation.valid) {
                    return errorResponse(
                        res,
                        400,
                        menuValidation.error,
                        "VALIDATION_FAILED",
                        { message: menuValidation.message },
                    );
                }
            }

            if (baseCurrency !== undefined && verification.business?.base_currency) {
                const requestedCurrency = String(baseCurrency).trim().toUpperCase();
                const authoritativeCurrency = verification.business.base_currency.trim().toUpperCase();
                if (requestedCurrency !== authoritativeCurrency) {
                    return errorResponse(res, 400, `Currency ${requestedCurrency} does not match business currency ${authoritativeCurrency}.`, "CURRENCY_MISMATCH");
                }
            }

            // Build dynamic update query
            const updates = [];
            const params = [businessId, contentId];
            let paramCount = 2;

            if (contentType !== undefined) { updates.push(`content_type = $${++paramCount}`); params.push(contentType); }
            if (categoryType !== undefined) { updates.push(`category_type = $${++paramCount}`); params.push(categoryType); }
            if (title !== undefined) { updates.push(`title = $${++paramCount}`); params.push(title); }
            if (description !== undefined) { updates.push(`description = $${++paramCount}`); params.push(description); }
            if (primaryLanguage !== undefined) { updates.push(`primary_language = $${++paramCount}`); params.push(primaryLanguage); }
            if (targetLanguages !== undefined) {
                updates.push(`target_languages = $${++paramCount}`); params.push(targetLanguages);
                // Reflect translation state immediately (don't wait for async pipeline).
                updates.push(`translation_status = '${Array.isArray(targetLanguages) && targetLanguages.length > 0 ? "pending" : "none"}'`);
            }
            if (contentData !== undefined) { updates.push(`content_data = $${++paramCount}`); params.push(JSON.stringify(contentData)); }
            if (mediaUrls !== undefined) { updates.push(`media_urls = $${++paramCount}`); params.push(mediaUrls); }
            if (thumbnailUrl !== undefined) { updates.push(`thumbnail_url = $${++paramCount}`); params.push(thumbnailUrl); }
            if (baseCurrency !== undefined) { updates.push(`base_currency = $${++paramCount}`); params.push(baseCurrency); }
            if (priceRange !== undefined) { updates.push(`price_range = $${++paramCount}`); params.push(priceRange); }
            if (isAlwaysAvailable !== undefined) { updates.push(`is_always_available = $${++paramCount}`); params.push(isAlwaysAvailable); }
            if (availableDays !== undefined) { updates.push(`available_days = $${++paramCount}`); params.push(availableDays); }
            if (availableTimeStart !== undefined) { updates.push(`available_time_start = $${++paramCount}`); params.push(availableTimeStart); }
            if (availableTimeEnd !== undefined) { updates.push(`available_time_end = $${++paramCount}`); params.push(availableTimeEnd); }
            if (scheduleRules !== undefined) { updates.push(`schedule_rules = $${++paramCount}`); params.push(scheduleRules ? JSON.stringify(scheduleRules) : null); }
            if (interactionConfig !== undefined) { updates.push(`interaction_config = $${++paramCount}`); params.push(JSON.stringify(interactionConfig)); }
            if (isActive !== undefined || publishedAtProvided) {
                updates.push(`is_active = $${++paramCount}`);
                params.push(resolvedIsActive);
            }
            if (expiresAt !== undefined) { updates.push(`expires_at = $${++paramCount}`); params.push(expiresAt || null); }
            if (publishedAtProvided) { updates.push(`published_at = $${++paramCount}`); params.push(resolvedPublishedAt || null); }
            if (notificationConfig !== undefined) { updates.push(`notification_config = $${++paramCount}`); params.push(notificationConfig ? JSON.stringify(notificationConfig) : null); }

            if (updates.length === 0) {
                return errorResponse(res, 400, "No fields to update", "VALIDATION_FAILED");
            }

            // Increment version on update
            updates.push("version = version + 1");
            updates.push("updated_at = NOW()");

            const updateQuery = `
        UPDATE business_content
        SET ${updates.join(", ")}
        WHERE business_id = $1 AND content_id = $2 AND is_deleted = FALSE
        RETURNING content_id, version, updated_at, translation_status, target_languages
      `;

            const result = await pool.query(updateQuery, params);

            if (result.rowCount === 0) {
                return errorResponse(res, 404, "Content not found", "NOT_FOUND");
            }

            logger.info(`[API] Content updated: ${contentId} for business ${businessId}`);

            // Trigger async translation if target_languages provided (Issue #637)
            if (targetLanguages && Array.isArray(targetLanguages) && targetLanguages.length > 0) {
                const contentQuery = `
          SELECT title, description, content_data, primary_language
          FROM business_content
          WHERE content_id = $1 AND business_id = $2
        `;
                const contentResult = await pool.query(contentQuery, [contentId, businessId]);

                if (contentResult.rowCount > 0) {
                    const currentContent = contentResult.rows[0];
                    triggerTranslation(pool, contentId, businessId, {
                        title: currentContent.title,
                        description: currentContent.description,
                        content_data: currentContent.content_data,
                    }, currentContent.primary_language, targetLanguages, req.user.uid).catch(error => {
                        logger.error(`Auto-translation failed for content ${contentId}:`, error);
                    });
                    logger.info(`Translation triggered for ${targetLanguages.length} languages`);
                }
            }

            // Auto-sync preparation stations from content (Issue #1262)
            emsService.syncStationsFromContent(businessId).catch(error => {
                logger.error(`Station sync failed for business ${businessId}:`, error);
            });

            // ── NMS Pipeline: create notification + broadcast if applicable ──
            if (notificationConfig && notificationConfig.enabled === true) {
                const contentIsActive = resolvedIsActive !== undefined ? resolvedIsActive : true;
                // Fire-and-forget: content is already saved, notification failure
                // must not delay the PUT response.
                _createContentNotification({
                    pool, businessId, uid: req.user.uid, contentId,
                    title: title || "",
                    description: description || "",
                    notificationConfig,
                    publishedAt: resolvedPublishedAt || new Date().toISOString(),
                    // Tri-state: undefined = leave the stored expiry alone.
                    expiresAt,
                    isPublishedNow: contentIsActive,
                });
            }

            return res.status(200).json({
                success: true,
                content_id: result.rows[0].content_id,
                version: result.rows[0].version,
                updated_at: result.rows[0].updated_at,
                translation_status: result.rows[0].translation_status,
                target_languages: result.rows[0].target_languages || [],
                message: "Content updated successfully",
            });
        } catch (error) {
            logger.error("[API] Update content error:", error);
            return errorResponse(res, 500, "Failed to update content", "INTERNAL", "Internal error",
            );
        }
    });

    /**
   * DELETE /api/businesses/:businessId/content/:contentId
   * Soft delete content.
   */
    app.delete("/api/businesses/:businessId/content/:contentId", authenticateUser, async (req, res) => {
        try {
            const { businessId, contentId } = req.params;

            // Verify business ownership
            const verification = await verifyBusinessOwnership(pool, businessId, req.user.uid);
            if (!verification.valid) {
                return res.status(verification.statusCode).json({
                    error: verification.error,
                    message: verification.message,
                });
            }

            const deleteQuery = `
        UPDATE business_content
        SET is_deleted = TRUE, deleted_at = NOW(), is_active = FALSE, updated_at = NOW()
        WHERE business_id = $1 AND content_id = $2 AND is_deleted = FALSE
        RETURNING content_id
      `;

            const result = await pool.query(deleteQuery, [businessId, contentId]);

            if (result.rowCount === 0) {
                return errorResponse(res, 404, "Content not found", "NOT_FOUND");
            }

            logger.info(`[API] Content deleted: ${contentId} for business ${businessId}`);

            return res.status(200).json({
                success: true,
                content_id: result.rows[0].content_id,
                message: "Content deleted successfully",
            });
        } catch (error) {
            logger.error("[API] Delete content error:", error);
            return errorResponse(res, 500, "Failed to delete content", "INTERNAL", "Internal error",
            );
        }
    });

    // ── AI Description Generator ─────────────────────────────────────────
    /**
   * POST /api/content/generate-description
   * AI-powered description generator via OpenAI.
   * Body: { name, category, cuisine }
   */
    app.post("/api/content/generate-description", authenticateUser, async (req, res) => {
        try {
            const { name, category, cuisine } = req.body;
            if (!name) return errorResponse(res, 400, "name required", "VALIDATION_FAILED");

            const googleKey = process.env.GOOGLE_API_KEY;
            const openaiKey = process.env.OPENAI_API_KEY;
            if (!googleKey && !openaiKey) return errorResponse(res, 500, "AI not configured", "INTERNAL");

            const prompt = `Write a short, appetizing menu description for "${name}"${category ? " (" + category + ")" : ""}${cuisine ? " in " + cuisine + " cuisine" : ""}. Maximum 500 characters. Make it sound delicious.`;

            const https = require("https");

            let description;
            if (googleKey) {
                const postData = JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: { temperature: 0.7, maxOutputTokens: 150 },
                });
                const result = await new Promise((resolve, reject) => {
                    const req = https.request({
                        method: "POST",
                        hostname: "generativelanguage.googleapis.com",
                        path: `/v1beta/models/gemini-2.0-flash:generateContent?key=${googleKey}`,
                        headers: { "Content-Type": "application/json" },
                    }, (resp) => { let d = ""; resp.on("data", c => d += c); resp.on("end", () => resolve(d)); });
                    req.on("error", reject);
                    req.write(postData);
                    req.end();
                });
                const parsed = JSON.parse(result);
                description = parsed.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
            } else {
                const postData = JSON.stringify({
                    model: "gpt-4o-mini",
                    messages: [{ role: "user", content: prompt }],
                    temperature: 0.7, max_tokens: 150,
                });
                const result = await new Promise((resolve, reject) => {
                    const req = https.request("https://api.openai.com/v1/chat/completions", {
                        method: "POST",
                        headers: { "Authorization": "Bearer " + openaiKey, "Content-Type": "application/json" },
                    }, (resp) => { let d = ""; resp.on("data", c => d += c); resp.on("end", () => resolve(d)); });
                    req.on("error", reject);
                    req.write(postData);
                    req.end();
                });
                const parsed = JSON.parse(result);
                description = parsed.choices?.[0]?.message?.content?.trim();
            }

            return res.json({ success: true, description: description || "" });
        } catch (error) {
            logger.error("Generate description error:", error);
            return errorResponse(res, 500, "Generation failed", "INTERNAL");
        }
    });

    // ── Version History ───────────────────────────────────────────────────
}

/**
 * NMS pipeline: creates (or refreshes) the `business_notifications` row for a
 * piece of content. **It does not send.** An active row is picked up by
 * `NotificationQueueService._getActiveNotifications` and delivered to nearby
 * users through the canonical gate chain — quiet hours, daily cap, allowed
 * hours/days, radius, segments, ML scoring, `notification_deliveries` rows and
 * the canonical `{ notificationId }` payload (M89 #2961).
 *
 * The previous version inserted the row unconditionally and then handed
 * delivery to a parallel broadcast sender; see
 * `services/content_notification_service.js` for the full rationale.
 *
 * This runs AFTER the content row is committed. Failures are logged but
 * never block the content response.
 *
 * @param {Object} opts
 * @param {Pool} opts.pool - PostgreSQL pool
 * @param {string} opts.businessId
 * @param {string} opts.uid - Owner UID
 * @param {string} opts.contentId
 * @param {string} opts.title - Content title
 * @param {string} opts.description - Content description
 * @param {Object} opts.notificationConfig - { enabled, target_radius_meters, target_segments }
 * @param {string} opts.publishedAt - ISO 8601 timestamp (row `start_date`)
 * @param {string|null|undefined} opts.expiresAt - Content expiry (row `end_date`)
 * @param {boolean} opts.isPublishedNow - Whether content is live immediately;
 *   a draft must never become deliverable merely because it carries a config.
 */
async function _createContentNotification({
    pool, businessId, uid, contentId,
    title, description, notificationConfig,
    publishedAt, expiresAt, isPublishedNow,
}) {
    try {
        await ensureContentNotification({
            pool,
            businessId,
            ownerUid: uid,
            contentId,
            title,
            description,
            notificationConfig,
            publishedAt,
            expiresAt,
            isActive: isPublishedNow === true,
        });
    } catch (error) {
        logger.error(`[NMS] Failed to create notification for content ${contentId}:`, error);
        // Non-blocking: content was already saved successfully.
    }
}

module.exports = { setupCrudRoutes };
