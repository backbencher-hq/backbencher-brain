cd <corpus-root>/mcp/backbencher-brain
export BB_NO_AUTO_REFRESH=1
q() { timeout 100 npx tsx src/cli/index.ts tool bb_ask --dir <corpus-root>/SampleApp --args "{\"query\":\"$1\",\"limit\":3}" 2>/dev/null | grep -oE "File: [^ ]+" | head -3 | sed 's/File: //'; }
while IFS='|' read -r Q EXP; do
  [ -z "$Q" ] && continue
  OUT=$(q "$Q"); RANK=0; i=1
  for f in $OUT; do [ "$f" = "$EXP" ] && RANK=$i && break; i=$((i+1)); done
  echo "$RANK|$Q"
done <<'PAIRS'
where is payment verified|lib/services/pms/stripe_service.dart
how is wallet balance recomputed|lib/repositories/wallet/wallet_repository_impl.dart
where are review photos uploaded|lib/services/upload/upload_service.dart
how does the auth interceptor work|lib/services/api/api_client.dart
how is the business discovery map ranked|lib/services/discovery/business_deduplicator.dart
how is the order number generated|lib/services/oms/order_service.dart
where is the firebase token refreshed|lib/services/auth/auth_repository.dart
how are push notifications handled in the foreground|lib/services/notification/fcm_notification_service.dart
where is the subscription billing history loaded|lib/features/settings/subscription/widgets/billing_history_list.dart
how is the search radius configured|lib/services/config/environment_config.dart
where are location queries written|lib/services/database/queries/location_queries.dart
how does the translation service work|lib/services/content/translation_service_impl.dart
where is the theme defined|lib/theme/theme_colors.dart
how is analytics tracked|lib/services/analytics/user_analytics_service.dart
where is the geofence calculated|lib/services/location/geofence_calculation_service.dart
how does the icebreaker chat repository work|lib/repositories/connections/icebreaker/icebreaker_repository.dart
where is the refund repository implemented|lib/repositories/wallet/refund_repository_impl.dart
how is the business registration service structured|lib/services/business/business_registration_service.dart
where is the deep link handler|lib/core/deep_link_handler.dart
PAIRS
