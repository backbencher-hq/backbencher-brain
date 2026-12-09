/**
 * NMS (Notification Management System) Routes for SampleApp
 * 
 * REST API endpoints for notification management, including:
 * - Geofence-triggered notifications
 * - Business notification CRUD
 * - User interaction tracking (view/click/dismiss)
 * - User preferences management
 * - Business/brand muting
 * - Analytics
 * 
 * Issue: #654 - [NMS-5] Backend: NMS API Routes
 * Milestone: NMS: Notification Management System (#31)
 * Date: January 23, 2026
 * 
 * @module nmsRoutes
 */

const { NotificationQueueService } = require("../services/notification_queue_service");
// M89 #2983: the target-segment vocabulary is owned by the classifier — the
// authoring routes validate against it instead of accepting any string.
const { SEGMENT_TYPES } = require("../services/user_segmentation_service");
const logger = require("firebase-functions/logger");
const { successResponse, errorResponse } = require("../utils/api_response");
const { authenticateUser } = require("../middleware/auth");

// ============================================================================
// MIDDLEWARE HELPERS
// ============================================================================

/**
 * Segments a campaign may target — the classifier's vocabulary minus
 * `unknown` (nothing can be classified `unknown` and want offers).
 * M89 #2983.
 */
const AUTHORABLE_SEGMENTS = Object.freeze(
    Object.values(SEGMENT_TYPES).filter((segment) => segment !== SEGMENT_TYPES.UNKNOWN),
);

/**
 * Validate a campaign's `target_segments` payload at authoring time.
 *
 * M89 #2983: this field was the ONE targeting field the routes never
 * normalized or validated (radius / hours / days all are), so the client's
 * stale `local_regular` was stored verbatim and then refused for every user
 * with `segment_mismatch` — a dead campaign nobody could see or log. An empty
 * / absent value means "all segments" and stays valid.
 *
 * @param {unknown} value
 * @returns {{ok: true, segments: (string[]|undefined)} | {ok: false, message: string}}
 */
function validateTargetSegments(value) {
    if (value === undefined || value === null) {
        return { ok: true, segments: undefined };
    }
    if (typeof value === "string") {
        // The app used to send a bare string here; it 500'd mid-INSERT. Accept
        // the one-element form rather than failing the request.
        value = [value];
    }
    if (!Array.isArray(value)) {
        return { ok: true, segments: undefined };
    }
    const unknownSegments = value.filter((segment) => !AUTHORABLE_SEGMENTS.includes(segment));
    if (unknownSegments.length > 0) {
        return {
            ok: false,
            message: `target_segments must be drawn from: ${AUTHORABLE_SEGMENTS.join(", ")} ` +
                `(unknown: ${unknownSegments.join(", ")})`,
        };
    }
    return { ok: true, segments: value };
}

// Token verification is delegated to the central authenticateUser
// middleware (middleware/auth.js) — single source of truth (M8 #2450).

/**
 * Verify user owns the business.
 * Must run AFTER authenticateUser.
 * @param {import('pg').Pool} pool - PostgreSQL connection pool
 * @returns {Function} Express middleware
 */
const verifyOwnership = (pool) => async (req, res, next) => {
    const businessId = req.params.businessId || req.body.businessId;
    const userUid = req.user.uid;

    if (!businessId) {
        return res.status(400).json({
            error: "bad_request",
            message: "businessId required",
        });
    }

    try {
        const result = await pool.query(
            "SELECT owner_uid FROM business_profiles WHERE business_id = $1 AND is_deleted = FALSE",
            [businessId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                error: "not_found",
                message: "Business not found",
            });
        }

        if (result.rows[0].owner_uid !== userUid) {
            return res.status(403).json({
                error: "forbidden",
                message: "You do not own this business",
            });
        }

        next();
    } catch (error) {
        logger.error("[NMS-OWNERSHIP] Ownership check failed", { error: error.message, businessId, userUid });
        return res.status(500).json({
            error: "internal_error",
            message: "Ownership verification failed",
        });
    }
};

/**
 * Verify user owns the notification.
 * Must run AFTER authenticateUser.
 * @param {import('pg').Pool} pool - PostgreSQL connection pool
 * @returns {Function} Express middleware
 */
const verifyNotificationOwnership = (pool) => async (req, res, next) => {
    const notificationId = req.params.notificationId || req.params.id;
    const userUid = req.user.uid;

    if (!notificationId) {
        return res.status(400).json({
            error: "bad_request",
            message: "notificationId required",
        });
    }

    try {
        const result = await pool.query(
            "SELECT owner_uid FROM business_notifications WHERE notification_id = $1 AND is_deleted = FALSE",
            [notificationId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                error: "not_found",
                message: "Notification not found",
            });
        }

        if (result.rows[0].owner_uid !== userUid) {
            return res.status(403).json({
                error: "forbidden",
                message: "You do not own this notification",
            });
        }

        next();
    } catch (error) {
        logger.error("[NMS-OWNERSHIP] Notification ownership check failed", { error: error.message, notificationId, userUid });
        return res.status(500).json({
            error: "internal_error",
            message: "Ownership verification failed",
        });
    }
};

/**
 * Validate required request body fields.
 * @param {Array<string>} fields - Required field names
 * @returns {Function} Express middleware
 */
const validateBody = (fields) => (req, res, next) => {
    const missing = fields.filter(field => !req.body[field] && req.body[field] !== 0 && req.body[field] !== false);
  
    if (missing.length > 0) {
        return res.status(400).json({
            error: "bad_request",
            message: `Missing required fields: ${missing.join(", ")}`,
        });
    }
  
    next();
};

/**
 * Sanitize string input to prevent injection.
 * @param {string} input - Raw input
 * @param {number} [maxLength=200] - Maximum allowed length
 * @returns {string|null} Sanitized string or null
 */
const sanitizeString = (input, maxLength = 200) => {
    if (typeof input !== "string") return null;
    return input.trim().substring(0, maxLength).replace(/[<>]/g, "");
};

/**
 * Generate unique notification ID.
 * Format: nms_{timestamp}_{random}
 * @returns {string} Notification ID
 */
const generateNotificationId = () => {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 10);
    return `nms_${timestamp}_${random}`;
};

// ============================================================================
// ROUTE SETUP
// ============================================================================

/**
 * Setup all NMS routes.
 * 
 * @param {Object} app - Express app instance
 * @param {import('pg').Pool} pool - PostgreSQL connection pool
 * @param {Object} admin - Firebase Admin SDK instance
 */
function setupNmsRoutes(app, pool, admin) {
    const queueService = new NotificationQueueService(pool, admin);
    const auth = authenticateUser;
    const ownership = verifyOwnership(pool);
    const notificationOwnership = verifyNotificationOwnership(pool);

    // ==========================================================================
    // POST /api/nms/geofence
    // Report geofence entry (triggered by app)
    // ==========================================================================
    app.post(
        "/api/nms/geofence",
        auth,
        // #2773: the app (NmsEndpoints/GeofenceService) sends snake_case
        // `business_id`; the route historically expected camelCase. Accept
        // both so the real client works and the older contract is preserved.
        validateBody(["latitude", "longitude"]),
        async (req, res) => {
            try {
                const businessId = req.body.businessId || req.body.business_id;
                if (!businessId) {
                    return res.status(400).json({
                        error: "bad_request",
                        message: "Missing required fields: businessId",
                    });
                }
                const { latitude, longitude, timezone } = req.body;
                // #2799: the Flutter client sends snake_case utc_offset_minutes;
                // accept camelCase too for API-client parity.
                const utcOffsetMinutes =
                    req.body.utc_offset_minutes ?? req.body.utcOffsetMinutes;
                const userId = req.user.uid;

                // Validate coordinates
                if (typeof latitude !== "number" || typeof longitude !== "number") {
                    return res.status(400).json({
                        error: "bad_request",
                        message: "latitude and longitude must be numbers",
                    });
                }

                if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
                    return res.status(400).json({
                        error: "bad_request",
                        message: "Invalid coordinates",
                    });
                }

                // #2799: the app's DateTime.now().timeZoneName is NOT an IANA
                // zone (e.g. "CEST"), so the rate limiter must fall back to a
                // numeric UTC offset from the device instead of silently UTC.
                const offsetMinutes =
                    typeof utcOffsetMinutes === "number" ? utcOffsetMinutes : null;

                const result = await queueService.processGeofenceEntry(
                    userId,
                    businessId,
                    { latitude, longitude },
                    timezone || "UTC",
                    offsetMinutes
                );

                logger.info("[NMS-GEOFENCE] Geofence processed", { userId, businessId, result });

                // #2773: the Flutter client's NotificationRepositoryImpl reads
                // `data['result']` for the GeofenceResult; return the queue
                // outcome nested under `result` with a top-level success flag.
                res.json({ success: true, result });
            } catch (error) {
                logger.error("[NMS-GEOFENCE] Geofence processing failed", { error: error.message });
                res.status(500).json({
                    error: "internal_error",
                    message: "Failed to process geofence entry",
                });
            }
        }
    );

    // ==========================================================================
    // GET /api/nms/business/:businessId/notifications
    // Get all notifications for a business
    // ==========================================================================
    app.get(
        "/api/nms/business/:businessId/notifications",
        auth,
        ownership,
        async (req, res) => {
            try {
                const { businessId } = req.params;
                const { includeDeleted } = req.query;

                const query = `
          SELECT * FROM business_notifications
          WHERE business_id = $1
          ${includeDeleted === "true" ? "" : "AND is_deleted = FALSE"}
          ORDER BY created_at DESC
        `;

                const result = await pool.query(query, [businessId]);

                logger.info("[NMS-GET] Retrieved notifications", { businessId, count: result.rows.length });

                res.json({
                    success: true,
                    notifications: result.rows,
                    count: result.rows.length,
                });
            } catch (error) {
                logger.error("[NMS-GET] Failed to retrieve notifications", { error: error.message });
                res.status(500).json({
                    error: "internal_error",
                    message: "Failed to retrieve notifications",
                });
            }
        }
    );

    // ==========================================================================
    // POST /api/nms/business/:businessId/notifications
    // Create notification
    // ==========================================================================
    // #2773: the Flutter client (NotificationRepositoryImpl) sends snake_case
    // keys (action_type, target_segment [singular], target_radius_meters, …);
    // the historical route read camelCase. Accept both shapes.
    app.post(
        "/api/nms/business/:businessId/notifications",
        auth,
        ownership,
        validateBody(["title", "body"]),
        async (req, res) => {
            try {
                const { businessId } = req.params;
                const b = req.body;
                const title = b.title ?? b.Title;
                const body = b.body;
                const imageUrl = b.imageUrl ?? b.image_url;
                const actionType = b.actionType ?? b.action_type;
                const actionUrl = b.actionUrl ?? b.action_url;
                const contentId = b.contentId ?? b.content_id;
                const rawTargetSegments = b.targetSegments ?? b.target_segment ?? b.target_segments;
                const targetRadiusMeters = b.targetRadiusMeters ?? b.target_radius_meters;
                const minDaysSinceLastVisit = b.minDaysSinceLastVisit ?? b.min_days_since_last_visit;
                const startDate = b.startDate ?? b.start_date;
                const endDate = b.endDate ?? b.end_date;
                const allowedHoursStart = b.allowedHoursStart ?? b.allowed_hours_start;
                const allowedHoursEnd = b.allowedHoursEnd ?? b.allowed_hours_end;
                const allowedDays = b.allowedDays ?? b.allowed_days;

                // M89 #2983: reject an unknown segment at authoring time.
                const segmentCheck = validateTargetSegments(rawTargetSegments);
                if (!segmentCheck.ok) {
                    return res.status(400).json({
                        error: "bad_request",
                        message: segmentCheck.message,
                    });
                }
                const targetSegments = segmentCheck.segments;

                // Validate title and body lengths
                if (title.length > 150) {
                    return res.status(400).json({
                        error: "bad_request",
                        message: "title must be 150 characters or less",
                    });
                }

                if (body.length > 1000) {
                    return res.status(400).json({
                        error: "bad_request",
                        message: "body must be 1000 characters or less",
                    });
                }

                // Validate action_type
                const validActionTypes = ["open_business", "open_content", "open_offer", "open_url", "none"];
                if (actionType && !validActionTypes.includes(actionType)) {
                    return res.status(400).json({
                        error: "bad_request",
                        message: `action_type must be one of: ${validActionTypes.join(", ")}`,
                    });
                }

                const notificationId = generateNotificationId();
                const ownerUid = req.user.uid;

                const query = `
          INSERT INTO business_notifications (
            notification_id,
            business_id,
            owner_uid,
            title,
            body,
            image_url,
            action_type,
            action_url,
            content_id,
            target_segments,
            target_radius_meters,
            min_days_since_last_visit,
            start_date,
            end_date,
            allowed_hours_start,
            allowed_hours_end,
            allowed_days
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17
          )
          RETURNING *
        `;

                const values = [
                    notificationId,
                    businessId,
                    ownerUid,
                    sanitizeString(title, 150),
                    sanitizeString(body, 1000),
                    imageUrl || null,
                    actionType || "open_business",
                    actionUrl || null,
                    contentId || null,
                    targetSegments || [],
                    targetRadiusMeters || 500,
                    minDaysSinceLastVisit || null,
                    startDate || null,
                    endDate || null,
                    allowedHoursStart || "08:00",
                    allowedHoursEnd || "21:00",
                    allowedDays || [0, 1, 2, 3, 4, 5, 6],
                ];

                const result = await pool.query(query, values);

                logger.info("[NMS-CREATE] Notification created", { notificationId, businessId, ownerUid });

                res.status(201).json({
                    success: true,
                    notification: result.rows[0],
                });
            } catch (error) {
                logger.error("[NMS-CREATE] Failed to create notification", { error: error.message });
                res.status(500).json({
                    error: "internal_error",
                    message: "Failed to create notification",
                });
            }
        }
    );

    // ==========================================================================
    // PUT/PATCH /api/nms/notifications/:notificationId
    // Update notification
    // ==========================================================================
    // #2773: the Flutter client PATCHes with snake_case keys; the historical
    // route was PUT with camelCase. Serve both verbs and both shapes from one
    // handler.
    const updateNotificationHandler = async (req, res) => {
        try {
            const { notificationId } = req.params;
            const b = req.body;
            const title = b.title;
            const body = b.body;
            const imageUrl = b.imageUrl ?? b.image_url;
            const actionType = b.actionType ?? b.action_type;
            const actionUrl = b.actionUrl ?? b.action_url;
            const contentId = b.contentId ?? b.content_id;
            const rawTargetSegments = b.targetSegments ?? b.target_segment ?? b.target_segments;
            const targetRadiusMeters = b.targetRadiusMeters ?? b.target_radius_meters;
            const minDaysSinceLastVisit = b.minDaysSinceLastVisit ?? b.min_days_since_last_visit;
            const startDate = b.startDate ?? b.start_date;
            const endDate = b.endDate ?? b.end_date;
            const allowedHoursStart = b.allowedHoursStart ?? b.allowed_hours_start;
            const allowedHoursEnd = b.allowedHoursEnd ?? b.allowed_hours_end;
            const allowedDays = b.allowedDays ?? b.allowed_days;

            // M89 #2983: an unvalidated edit is the same hole as an unvalidated
            // create — a stale value would silently never match.
            const segmentCheck = validateTargetSegments(rawTargetSegments);
            if (!segmentCheck.ok) {
                return res.status(400).json({
                    error: "bad_request",
                    message: segmentCheck.message,
                });
            }
            const targetSegments = segmentCheck.segments;

                // Build dynamic update query
                const updates = [];
                const values = [];
                let paramIndex = 1;

                if (title !== undefined) {
                    if (title.length > 150) {
                        return res.status(400).json({
                            error: "bad_request",
                            message: "title must be 150 characters or less",
                        });
                    }
                    updates.push(`title = $${paramIndex++}`);
                    values.push(sanitizeString(title, 150));
                }

                if (body !== undefined) {
                    if (body.length > 1000) {
                        return res.status(400).json({
                            error: "bad_request",
                            message: "body must be 1000 characters or less",
                        });
                    }
                    updates.push(`body = $${paramIndex++}`);
                    values.push(sanitizeString(body, 1000));
                }

                if (imageUrl !== undefined) {
                    updates.push(`image_url = $${paramIndex++}`);
                    values.push(imageUrl);
                }

                if (actionType !== undefined) {
                    const validActionTypes = ["open_business", "open_content", "open_offer", "open_url", "none"];
                    if (!validActionTypes.includes(actionType)) {
                        return res.status(400).json({
                            error: "bad_request",
                            message: `action_type must be one of: ${validActionTypes.join(", ")}`,
                        });
                    }
                    updates.push(`action_type = $${paramIndex++}`);
                    values.push(actionType);
                }

                if (actionUrl !== undefined) {
                    updates.push(`action_url = $${paramIndex++}`);
                    values.push(actionUrl);
                }

                if (contentId !== undefined) {
                    updates.push(`content_id = $${paramIndex++}`);
                    values.push(contentId);
                }

                if (targetSegments !== undefined) {
                    updates.push(`target_segments = $${paramIndex++}`);
                    values.push(targetSegments);
                }

                if (targetRadiusMeters !== undefined) {
                    updates.push(`target_radius_meters = $${paramIndex++}`);
                    values.push(targetRadiusMeters);
                }

                if (minDaysSinceLastVisit !== undefined) {
                    updates.push(`min_days_since_last_visit = $${paramIndex++}`);
                    values.push(minDaysSinceLastVisit);
                }

                if (startDate !== undefined) {
                    updates.push(`start_date = $${paramIndex++}`);
                    values.push(startDate);
                }

                if (endDate !== undefined) {
                    updates.push(`end_date = $${paramIndex++}`);
                    values.push(endDate);
                }

                if (allowedHoursStart !== undefined) {
                    updates.push(`allowed_hours_start = $${paramIndex++}`);
                    values.push(allowedHoursStart);
                }

                if (allowedHoursEnd !== undefined) {
                    updates.push(`allowed_hours_end = $${paramIndex++}`);
                    values.push(allowedHoursEnd);
                }

                if (allowedDays !== undefined) {
                    updates.push(`allowed_days = $${paramIndex++}`);
                    values.push(allowedDays);
                }

                if (updates.length === 0) {
                    return res.status(400).json({
                        error: "bad_request",
                        message: "No fields to update",
                    });
                }

                updates.push("updated_at = NOW()");
                updates.push("sync_version = sync_version + 1");

                values.push(notificationId);

                const query = `
          UPDATE business_notifications
          SET ${updates.join(", ")}
          WHERE notification_id = $${paramIndex}
          AND is_deleted = FALSE
          RETURNING *
        `;

                const result = await pool.query(query, values);

                if (result.rows.length === 0) {
                    return res.status(404).json({
                        error: "not_found",
                        message: "Notification not found",
                    });
                }

                logger.info("[NMS-UPDATE] Notification updated", { notificationId });

                res.json({
                    success: true,
                    notification: result.rows[0],
                });
            } catch (error) {
                logger.error("[NMS-UPDATE] Failed to update notification", { error: error.message });
                res.status(500).json({
                    error: "internal_error",
                    message: "Failed to update notification",
                });
            }
    };

    app.put("/api/nms/notifications/:notificationId", auth, notificationOwnership, updateNotificationHandler);
    app.patch("/api/nms/notifications/:notificationId", auth, notificationOwnership, updateNotificationHandler);

    // ==========================================================================
    // DELETE /api/nms/notifications/:notificationId
    // Soft delete notification
    // ==========================================================================
    app.delete(
        "/api/nms/notifications/:notificationId",
        auth,
        notificationOwnership,
        async (req, res) => {
            try {
                const { notificationId } = req.params;

                const query = `
          UPDATE business_notifications
          SET is_deleted = TRUE, deleted_at = NOW(), updated_at = NOW(), sync_version = sync_version + 1
          WHERE notification_id = $1
          AND is_deleted = FALSE
          RETURNING notification_id
        `;

                const result = await pool.query(query, [notificationId]);

                if (result.rows.length === 0) {
                    return res.status(404).json({
                        error: "not_found",
                        message: "Notification not found or already deleted",
                    });
                }

                logger.info("[NMS-DELETE] Notification deleted", { notificationId });

                res.json({
                    success: true,
                    message: "Notification deleted successfully",
                });
            } catch (error) {
                logger.error("[NMS-DELETE] Failed to delete notification", { error: error.message });
                res.status(500).json({
                    error: "internal_error",
                    message: "Failed to delete notification",
                });
            }
        }
    );

    // ==========================================================================
    // POST/PATCH /api/nms/notifications/:notificationId/toggle
    // Activate/deactivate notification
    // ==========================================================================
    // #2773: the Flutter client PATCHes with `{ is_active: bool }` — it sends
    // the DESIRED state, not a blind flip. The historical POST contract
    // flipped the state. Both verbs are served: honor an explicit is_active
    // from the body, otherwise flip (backward-compatible).
    const toggleNotificationHandler = async (req, res) => {
        try {
            const { notificationId } = req.params;
            const desiredState = req.body ? req.body.is_active : undefined;

            let query;
            let values;
            if (desiredState === undefined) {
                // Historical flip semantics (POST without body).
                query = `
          UPDATE business_notifications
          SET is_active = NOT is_active, updated_at = NOW(), sync_version = sync_version + 1
          WHERE notification_id = $1
          AND is_deleted = FALSE
          RETURNING is_active
        `;
                values = [notificationId];
            } else {
                query = `
          UPDATE business_notifications
          SET is_active = $2, updated_at = NOW(), sync_version = sync_version + 1
          WHERE notification_id = $1
          AND is_deleted = FALSE
          RETURNING is_active
        `;
                values = [notificationId, !!desiredState];
            }

            const result = await pool.query(query, values);

            if (result.rows.length === 0) {
                return res.status(404).json({
                    error: "not_found",
                    message: "Notification not found",
                });
            }

                const isActive = result.rows[0].is_active;

                logger.info("[NMS-TOGGLE] Notification toggled", { notificationId, isActive });

                res.json({
                    success: true,
                    is_active: isActive,
                    message: `Notification ${isActive ? "activated" : "deactivated"}`,
                });
            } catch (error) {
                logger.error("[NMS-TOGGLE] Failed to toggle notification", { error: error.message });
                res.status(500).json({
                    error: "internal_error",
                    message: "Failed to toggle notification",
                });
            }
    };

    app.post("/api/nms/notifications/:notificationId/toggle", auth, notificationOwnership, toggleNotificationHandler);
    app.patch("/api/nms/notifications/:notificationId/toggle", auth, notificationOwnership, toggleNotificationHandler);

    // ==========================================================================
    // GET /api/nms/analytics/:notificationId
    // Get notification analytics
    // ==========================================================================
    app.get(
        "/api/nms/analytics/:notificationId",
        auth,
        notificationOwnership,
        async (req, res) => {
            try {
                const { notificationId } = req.params;

                // Get notification stats
                const notificationQuery = `
          SELECT 
            notification_id,
            title,
            sent_count,
            view_count,
            click_count,
            is_active,
            created_at
          FROM business_notifications
          WHERE notification_id = $1
          AND is_deleted = FALSE
        `;

                const notificationResult = await pool.query(notificationQuery, [notificationId]);

                if (notificationResult.rows.length === 0) {
                    return res.status(404).json({
                        error: "not_found",
                        message: "Notification not found",
                    });
                }

                // Get delivery stats
                const deliveryQuery = `
          SELECT 
            COUNT(*) as total_deliveries,
            COUNT(viewed_at) as viewed_count,
            COUNT(clicked_at) as clicked_count,
            COUNT(dismissed_at) as dismissed_count,
            COUNT(CASE WHEN delivery_status = 'failed' THEN 1 END) as failed_count,
            COUNT(CASE WHEN delivery_status = 'rate_limited' THEN 1 END) as rate_limited_count
          FROM notification_deliveries
          WHERE notification_id = $1
        `;

                const deliveryResult = await pool.query(deliveryQuery, [notificationId]);

                const notification = notificationResult.rows[0];
                const delivery = deliveryResult.rows[0];

                // Calculate rates
                const sentCount = parseInt(notification.sent_count) || 0;
                const viewRate = sentCount > 0 ? ((parseInt(delivery.viewed_count) || 0) / sentCount * 100).toFixed(2) : 0;
                const clickRate = sentCount > 0 ? ((parseInt(delivery.clicked_count) || 0) / sentCount * 100).toFixed(2) : 0;

                logger.info("[NMS-ANALYTICS] Analytics retrieved", { notificationId });

                res.json({
                    success: true,
                    analytics: {
                        notification_id: notification.notification_id,
                        title: notification.title,
                        is_active: notification.is_active,
                        created_at: notification.created_at,
                        sent_count: sentCount,
                        view_count: parseInt(notification.view_count) || 0,
                        click_count: parseInt(notification.click_count) || 0,
                        total_deliveries: parseInt(delivery.total_deliveries) || 0,
                        viewed_count: parseInt(delivery.viewed_count) || 0,
                        clicked_count: parseInt(delivery.clicked_count) || 0,
                        dismissed_count: parseInt(delivery.dismissed_count) || 0,
                        failed_count: parseInt(delivery.failed_count) || 0,
                        rate_limited_count: parseInt(delivery.rate_limited_count) || 0,
                        view_rate: parseFloat(viewRate),
                        click_rate: parseFloat(clickRate),
                    },
                });
            } catch (error) {
                logger.error("[NMS-ANALYTICS] Failed to retrieve analytics", { error: error.message });
                res.status(500).json({
                    error: "internal_error",
                    message: "Failed to retrieve analytics",
                });
            }
        }
    );

    // ==========================================================================
    // POST /api/nms/interaction
    // Record user interaction (view/click/dismiss)
    // ==========================================================================
    app.post(
        "/api/nms/interaction",
        auth,
        // #2773: the app sends snake_case (`notification_id`,
        // `interaction_type`); accept both shapes.
        async (req, res) => {
            try {
                const notificationId =
                    req.body.notificationId || req.body.notification_id;
                const interactionType =
                    req.body.interactionType || req.body.interaction_type;
                if (!notificationId || !interactionType) {
                    return res.status(400).json({
                        error: "bad_request",
                        message: "Missing required fields: notificationId, interactionType",
                    });
                }
                const userId = req.user.uid;

                // Validate interaction type
                const columnMap = {
                    view: "viewed_at",
                    click: "clicked_at",
                    dismiss: "dismissed_at",
                };

                const column = columnMap[interactionType];
                if (!column) {
                    return res.status(400).json({
                        error: "bad_request",
                        message: "interaction_type must be one of: view, click, dismiss",
                    });
                }

                // Update notification_deliveries
                const deliveryQuery = `
          UPDATE notification_deliveries
          SET ${column} = NOW()
          WHERE user_uid = $1 AND notification_id = $2
          AND ${column} IS NULL
          RETURNING id
        `;

                const deliveryResult = await pool.query(deliveryQuery, [userId, notificationId]);

                // M22 ML-1 #2844 — outcome back-fill (closes the ML training
                // loop): write the interaction into `ml_filtering_log` so the
                // model actually has labels to learn from. Before this change
                // `actual_viewed/clicked/dismissed` had ZERO writers — analytics
                // read them, nobody wrote them. The UPDATE matches by (user,
                // notification) and only fills columns that are still NULL, so:
                // - a tray tap + an inbox tap for the same push → exactly one
                //   click row (the second arrives with actual_clicked already
                //   TRUE and no-ops),
                // - a view then a click leave BOTH signals on the same row,
                // - the write is fire-and-forget for the HTTP response (a log
                //   failure must never fail a user-visible tap) and errors are
                //   logged for monitoring.
                let backfilled = false;
                try {
                    const backfillQuery = `
          UPDATE ml_filtering_log
          SET
            actual_viewed = COALESCE(actual_viewed, $3::boolean),
            actual_clicked = COALESCE(actual_clicked, $4::boolean),
            actual_dismissed = COALESCE(actual_dismissed, $5::boolean),
            outcome_updated_at = NOW()
          WHERE user_uid = $1
            AND notification_id = $2
            AND (
              (actual_viewed IS NULL AND $3::boolean) OR
              (actual_clicked IS NULL AND $4::boolean) OR
              (actual_dismissed IS NULL AND $5::boolean)
            )
        `;
                    const backfillResult = await pool.query(backfillQuery, [
                        userId,
                        notificationId,
                        interactionType === "view",
                        interactionType === "click",
                        interactionType === "dismiss",
                    ]);
                    backfilled = backfillResult.rowCount > 0;
                } catch (backfillError) {
                    // Non-fatal by design (see comment above) — monitoring sees it.
                    logger.warn("[NMS-INTERACTION] ml_filtering_log outcome back-fill failed", {
                        userId,
                        notificationId,
                        interactionType,
                        error: backfillError.message,
                    });
                }

                // Update notification analytics (even if delivery record doesn't exist)
                // M22 ML-1 #2844: the counter increment is gated on the same
                // first-interaction fact the delivery row exposes (`IS NULL` /
                // `rows.length > 0`), so a repeat tap updates timestamps only
                // and cannot double-count the campaign's click/view/dismiss
                // totals. The brand fallback inherits the same gate.
                const countColumn = `${interactionType}_count`;
                const analyticsQuery = `
          UPDATE business_notifications
          SET ${countColumn} = ${countColumn} + 1, sync_version = sync_version + 1
          WHERE notification_id = $1
          AND is_deleted = FALSE
          AND $2::boolean
          RETURNING ${countColumn}
        `;

                const analyticsResult = await pool.query(analyticsQuery, [
                    notificationId,
                    deliveryResult.rows.length > 0,
                ]);

                // M22 NMS-5 #2843: brand-campaign offers carry notification_id =
                // campaign_id, which does not exist in business_notifications —
                // fall back to the brand campaign counters so a click on a brand
                // offer is recorded, not 404'd. Campaign ids use the
                // `campaign_` prefix namespace (brand_service.js), so this
                // fallback can never double-count a business row.
                if (analyticsResult.rows.length === 0 &&
                    notificationId.startsWith("campaign_")) {
                    const brandCountColumn =
                        interactionType === "click" ? "total_clicks" : null;
                    if (brandCountColumn) {
                        const brandQuery = `
            UPDATE brand_campaigns
            SET ${brandCountColumn} = ${brandCountColumn} + 1, updated_at = NOW()
            WHERE campaign_id = $1
            RETURNING ${brandCountColumn}
          `;
                        const brandResult = await pool.query(brandQuery, [notificationId]);
                        if (brandResult.rows.length > 0) {
                            logger.info("[NMS-INTERACTION] Brand campaign interaction recorded", {
                                userId,
                                notificationId,
                                interactionType,
                                deliveryUpdated: deliveryResult.rows.length > 0,
                            });
                            return res.json({
                                success: true,
                                interaction_type: interactionType,
                                recorded: true,
                            });
                        }
                    } else {
                        // view/dismiss on a brand row: the delivery row is the
                        // record of truth (updated above); campaign counters
                        // track clicks only. Acknowledge instead of 404.
                        if (deliveryResult.rows.length > 0) {
                            return res.json({
                                success: true,
                                interaction_type: interactionType,
                                recorded: true,
                            });
                        }
                    }
                }

                if (analyticsResult.rows.length === 0) {
                    // M22 ML-1 #2844: the delivery row is the record of truth —
                    // an interaction whose delivery row updated (first tap on a
                    // brand offer, or the business row was deleted since send)
                    // is acknowledged, not 404'd. A repeat tap on a now-gone row
                    // is also acknowledged (idempotent no-op, timestamps were
                    // already set) so a double-fire never surfaces an error.
                    if (deliveryResult.rows.length > 0) {
                        logger.info("[NMS-INTERACTION] Interaction recorded on delivery row (campaign row absent)", {
                            userId,
                            notificationId,
                            interactionType,
                        });
                        return res.json({
                            success: true,
                            interaction_type: interactionType,
                            recorded: true,
                        });
                    }
                    return res.status(404).json({
                        error: "not_found",
                        message: "Notification not found",
                    });
                }

                logger.info("[NMS-INTERACTION] Interaction recorded", { 
                    userId, 
                    notificationId, 
                    interactionType,
                    deliveryUpdated: deliveryResult.rows.length > 0,
                    mlBackfilled: backfilled,
                });

                res.json({
                    success: true,
                    interaction_type: interactionType,
                    recorded: true,
                });
            } catch (error) {
                logger.error("[NMS-INTERACTION] Failed to record interaction", { error: error.message });
                res.status(500).json({
                    error: "internal_error",
                    message: "Failed to record interaction",
                });
            }
        }
    );

    // ==========================================================================
    // GET /api/nms/preferences  (also /api/nms/user/preferences)
    // Get user notification preferences
    // ==========================================================================
    // #2773: the app (NmsEndpoints) calls /nms/preferences; the historical
    // route was /nms/user/preferences. Serve both paths from one handler.
    const getPreferencesHandler = async (req, res) => {
        try {
            const userId = req.user.uid;

            const query = `
        SELECT * FROM user_notification_preferences
        WHERE user_uid = $1
      `;

            const result = await pool.query(query, [userId]);

            // #2660/#2773 contract: the app's NotificationPreferences model
            // requires `id` and `user_uid` as strings and treats the three
            // allow_* / notifications_enabled booleans as non-null (DB rows
            // can hold NULLs from partial updates). Normalize every row —
            // and synthesize defaults when none exists — through one
            // contract-safe shape.
            const toContract = (row) => ({
                id: String(row.id ?? ""),
                user_uid: String(row.user_uid ?? userId),
                // M22 NMS-1 #2839: NMS is OPT-IN — a user who never opted in
                // (no row, or a row predating the consent flip) must read as
                // notifications_enabled=false. The GET contract, the DB
                // default, and the app model all agree on OFF.
                notifications_enabled: row.notifications_enabled ?? false,
                max_per_day: row.max_per_day ?? 3,
                quiet_hours_start: row.quiet_hours_start ?? null,
                quiet_hours_end: row.quiet_hours_end ?? null,
                muted_business_ids: row.muted_business_ids ?? [],
                muted_brand_ids: row.muted_brand_ids ?? [],
                muted_categories: row.muted_categories ?? [],
                allow_proximity_notifications: row.allow_proximity_notifications ?? true,
                allow_offer_notifications: row.allow_offer_notifications ?? true,
                allow_reminder_notifications: row.allow_reminder_notifications ?? true,
                created_at: row.created_at ?? null,
                updated_at: row.updated_at ?? null,
            });

            if (result.rows.length === 0) {
                // Return defaults if no preferences exist
                return res.json({
                    success: true,
                    preferences: toContract({}),
                });
            }

            logger.info("[NMS-PREFS] Preferences retrieved", { userId });

            res.json({
                success: true,
                preferences: toContract(result.rows[0]),
            });
        } catch (error) {
            logger.error("[NMS-PREFS] Failed to retrieve preferences", { error: error.message });
            res.status(500).json({
                error: "internal_error",
                message: "Failed to retrieve preferences",
            });
        }
    };

    // ==========================================================================
    // GET /api/nms/user/deliveries
    // Offers inbox (M22 NMS-4 #2842): the user's own NMS delivery rows with
    // the campaign data needed to render an offer row (title/body/image,
    // action deep-link, business name) and the interaction timestamps.
    // Deliberately user-scoped (`user_uid = req.user.uid`) — a user only ever
    // sees their own deliveries. Includes rows whose campaign was later
    // deleted (LEFT JOIN) so history never silently disappears.
    // ==========================================================================
    app.get(
        "/api/nms/user/deliveries",
        auth,
        async (req, res) => {
            try {
                const userId = req.user.uid;
                const limit = Math.min(parseInt(req.query.limit, 10) || 50, 100);
                const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

                const query = `
          SELECT
            d.id AS delivery_id,
            d.notification_id,
            d.business_id,
            d.delivered_at,
            d.delivery_status,
            d.viewed_at,
            d.clicked_at,
            d.dismissed_at,
            n.title,
            n.body,
            n.image_url,
            n.action_type,
            n.action_url,
            n.content_id,
            n.is_deleted,
            bp.name AS business_name,
            -- M22 NMS-5 #2843: brand-campaign deliveries join brand_campaigns
            -- (notification_id = campaign_id namespace) + the brand's display
            -- name; NULL for business rows.
            bc.campaign_id AS brand_campaign_id,
            -- #2961: brand_campaigns has no soft-delete column (its lifecycle
            -- is the status enum draft/scheduled/active/ended/cancelled plus a
            -- hard delete). Selecting a nonexistent one made this whole route
            -- 500 and broke the Offers inbox for every user, so a cancelled
            -- campaign is the only in-schema signal that an offer is not live.
            bc.status = 'cancelled' AS brand_campaign_deleted,
            br.name AS brand_name
          FROM notification_deliveries d
          LEFT JOIN business_notifications n ON n.notification_id = d.notification_id
          LEFT JOIN business_profiles bp ON bp.business_id = d.business_id
          LEFT JOIN brand_campaigns bc ON bc.campaign_id = d.notification_id
          LEFT JOIN brand_profiles br ON br.brand_id = d.brand_id
          WHERE d.user_uid = $1
            AND d.dismissed_at IS NULL
          ORDER BY d.delivered_at DESC
          LIMIT $2 OFFSET $3
        `;

                const result = await pool.query(query, [userId, limit, offset]);

                res.json({
                    success: true,
                    deliveries: result.rows.map((row) => ({
                        delivery_id: row.delivery_id,
                        notification_id: row.notification_id,
                        business_id: row.business_id,
                        business_name: row.business_name ?? null,
                        // M22 NMS-5 #2843: brand-offer rows carry the brand's
                        // name as the sender (with a point fallback); the app
                        // renders it in the same sender line.
                        brand_id: row.brand_campaign_id ? row.brand_name : null,
                        title: row.title ?? null,
                        body: row.body ?? null,
                        image_url: row.image_url ?? null,
                        action_type: row.action_type ?? null,
                        action_url: row.action_url ?? null,
                        content_id: row.content_id ?? null,
                        campaign_deleted:
                            row.is_deleted === true ||
                            row.brand_campaign_deleted === true,
                        delivered_at: row.delivered_at,
                        viewed_at: row.viewed_at ?? null,
                        clicked_at: row.clicked_at ?? null,
                        dismissed_at: row.dismissed_at ?? null,
                    })),
                });
            } catch (error) {
                logger.error("[NMS-DELIVERIES] Failed to list user deliveries", { error: error.message });
                res.status(500).json({
                    error: "internal_error",
                    message: "Failed to list deliveries",
                });
            }
        }
    );

    app.get("/api/nms/preferences", auth, getPreferencesHandler);
    app.get("/api/nms/user/preferences", auth, getPreferencesHandler);

    // ==========================================================================
    // PUT/PATCH /api/nms/preferences  (also /api/nms/user/preferences)
    // Update user notification preferences
    // ==========================================================================
    // #2773: accept snake_case body keys (the app's NotificationPreferences
    // model sends max_per_day/quiet_start/allow_* snake_case) AND the older
    // camelCase keys, on both paths and both verbs.
    const updatePreferencesHandler = async (req, res) => {
        try {
            const userId = req.user.uid;
            const b = req.body;
            const notificationsEnabled =
                b.notifications_enabled ?? b.notificationsEnabled ?? b.enabled;
            const maxPerDay = b.max_per_day ?? b.maxPerDay;
            const quietHoursStart = b.quiet_hours_start ?? b.quietHoursStart ?? b.quiet_start;
            const quietHoursEnd = b.quiet_hours_end ?? b.quietHoursEnd ?? b.quiet_end;
            const allowProximityNotifications =
                b.allow_proximity_notifications ??
                b.allowProximityNotifications ??
                b.allow_proximity;
            const allowOfferNotifications =
                b.allow_offer_notifications ??
                b.allowOfferNotifications ??
                b.allow_offers;
            const allowReminderNotifications =
                b.allow_reminder_notifications ??
                b.allowReminderNotifications ??
                b.allow_reminders;

            // Validate maxPerDay
            if (maxPerDay !== undefined && (maxPerDay < 0 || maxPerDay > 100)) {
                return res.status(400).json({
                    error: "bad_request",
                    message: "max_per_day must be between 0 and 100",
                });
            }

            // Upsert preferences
            const query = `
        INSERT INTO user_notification_preferences (
          user_uid,
          notifications_enabled,
          max_per_day,
          quiet_hours_start,
          quiet_hours_end,
          allow_proximity_notifications,
          allow_offer_notifications,
          allow_reminder_notifications
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (user_uid)
        DO UPDATE SET
          notifications_enabled = COALESCE($2, user_notification_preferences.notifications_enabled),
          max_per_day = COALESCE($3, user_notification_preferences.max_per_day),
          quiet_hours_start = COALESCE($4, user_notification_preferences.quiet_hours_start),
          quiet_hours_end = COALESCE($5, user_notification_preferences.quiet_hours_end),
          allow_proximity_notifications = COALESCE($6, user_notification_preferences.allow_proximity_notifications),
          allow_offer_notifications = COALESCE($7, user_notification_preferences.allow_offer_notifications),
          allow_reminder_notifications = COALESCE($8, user_notification_preferences.allow_reminder_notifications),
          updated_at = NOW()
        RETURNING *
      `;

            const values = [
                userId,
                notificationsEnabled,
                maxPerDay,
                quietHoursStart,
                quietHoursEnd,
                allowProximityNotifications,
                allowOfferNotifications,
                allowReminderNotifications,
            ];

            const result = await pool.query(query, values);

            logger.info("[NMS-PREFS] Preferences updated", { userId });

            res.json({
                success: true,
                preferences: result.rows[0],
            });
        } catch (error) {
            logger.error("[NMS-PREFS] Failed to update preferences", { error: error.message });
            res.status(500).json({
                error: "internal_error",
                message: "Failed to update preferences",
            });
        }
    };

    app.put("/api/nms/preferences", auth, updatePreferencesHandler);
    app.patch("/api/nms/preferences", auth, updatePreferencesHandler);
    app.put("/api/nms/user/preferences", auth, updatePreferencesHandler);
    app.patch("/api/nms/user/preferences", auth, updatePreferencesHandler);

    // ==========================================================================
    // POST /api/nms/mute  (also /api/nms/user/mute)
    // Mute business/brand/category
    // ==========================================================================
    // #2773: the app (NmsEndpoints/NotificationRepositoryImpl) POSTs
    // snake_case `{business_id?, brand_id?, category?}` to /nms/mute. The
    // historical route expected `{type, id}` on /api/nms/user/mute. One
    // handler accepts both shapes on both paths.
    const muteHandler = async (req, res) => {
        try {
            const userId = req.user.uid;
            const b = req.body;

            // Accept both the app's entity shape and the historical type/id shape.
            let type = b.type;
            let id = b.id;
            if (!type) {
                if (b.business_id || b.businessId) {
                    type = "business";
                    id = b.business_id || b.businessId;
                } else if (b.brand_id || b.brandId) {
                    type = "brand";
                    id = b.brand_id || b.brandId;
                } else if (b.category) {
                    type = "category";
                    id = b.category;
                }
            }

            if (!type || !id) {
                return res.status(400).json({
                    error: "bad_request",
                    message: "Provide {type, id} or one of business_id/brand_id/category",
                });
            }

            // Validate type
            if (!["business", "brand", "category"].includes(type)) {
                return res.status(400).json({
                    error: "bad_request",
                    message: "type must be one of: business, brand, category",
                });
            }

            const columnMap = {
                business: "muted_business_ids",
                brand: "muted_brand_ids",
                category: "muted_categories",
            };

            const column = columnMap[type];

            // Upsert and append to array
            const query = `
          INSERT INTO user_notification_preferences (user_uid, ${column})
          VALUES ($1, ARRAY[$2])
          ON CONFLICT (user_uid)
          DO UPDATE SET
            ${column} = array_append(
              COALESCE(user_notification_preferences.${column}, '{}'),
              $2
            ),
            updated_at = NOW()
          RETURNING ${column}
        `;

            const result = await pool.query(query, [userId, id]);

            logger.info("[NMS-MUTE] Muted", { userId, type, id });

            res.json({
                success: true,
                type,
                id,
                muted_ids: result.rows[0][column],
            });
        } catch (error) {
            logger.error("[NMS-MUTE] Failed to mute", { error: error.message });
            res.status(500).json({
                error: "internal_error",
                message: "Failed to mute",
            });
        }
    };

    app.post("/api/nms/mute", auth, muteHandler);
    app.post("/api/nms/user/mute", auth, muteHandler);

    // ==========================================================================
    // DELETE /api/nms/mute  (also /api/nms/user/mute)
    // Unmute business/brand/category
    // ==========================================================================
    // #2773: the app POSTs to /nms/unmute (same snake_case entity body); the
    // historical route was DELETE /api/nms/user/mute with {type, id}. Serve
    // all three shapes from one handler.
    const unmuteHandler = async (req, res) => {
        try {
            const userId = req.user.uid;
            const b = req.body;

            let type = b.type;
            let id = b.id;
            if (!type) {
                if (b.business_id || b.businessId) {
                    type = "business";
                    id = b.business_id || b.businessId;
                } else if (b.brand_id || b.brandId) {
                    type = "brand";
                    id = b.brand_id || b.brandId;
                } else if (b.category) {
                    type = "category";
                    id = b.category;
                }
            }

            if (!type || !id) {
                return res.status(400).json({
                    error: "bad_request",
                    message: "Provide {type, id} or one of business_id/brand_id/category",
                });
            }

            // Validate type
            if (!["business", "brand", "category"].includes(type)) {
                return res.status(400).json({
                    error: "bad_request",
                    message: "type must be one of: business, brand, category",
                });
            }

            const columnMap = {
                business: "muted_business_ids",
                brand: "muted_brand_ids",
                category: "muted_categories",
            };

            const column = columnMap[type];

            // Remove from array
            const query = `
          UPDATE user_notification_preferences
          SET ${column} = array_remove(${column}, $2), updated_at = NOW()
          WHERE user_uid = $1
          RETURNING ${column}
        `;

            const result = await pool.query(query, [userId, id]);

            if (result.rows.length === 0) {
                return res.status(404).json({
                    error: "not_found",
                    message: "User preferences not found",
                });
            }

            logger.info("[NMS-UNMUTE] Unmuted", { userId, type, id });

            res.json({
                success: true,
                type,
                id,
                muted_ids: result.rows[0][column],
            });
        } catch (error) {
            logger.error("[NMS-UNMUTE] Failed to unmute", { error: error.message });
            res.status(500).json({
                error: "internal_error",
                message: "Failed to unmute",
            });
        }
    };

    app.delete("/api/nms/user/mute", auth, unmuteHandler);
    app.delete("/api/nms/mute", auth, unmuteHandler);
    app.post("/api/nms/unmute", auth, unmuteHandler);

    logger.info("[NMS] All NMS routes registered");
}

module.exports = { setupNmsRoutes };
