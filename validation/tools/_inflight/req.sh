cd <corpus-root>/mcp/backbencher-brain
export BB_NO_AUTO_REFRESH=1
q() { timeout 120 npx tsx src/cli/index.ts tool bb_ask --dir <corpus-root>/SampleApp --args "{\"query\":\"$1\",\"limit\":3}" 2>/dev/null | grep -oE "File: [^ ]+" | head -3 | sed 's/File: //'; }
for pair in \
  "where is payment verified|lib/services/pms/stripe_service.dart" \
  "how is wallet balance recomputed|lib/repositories/wallet/wallet_repository_impl.dart" \
  "where are review photos uploaded|lib/services/upload/upload_service.dart" \
  "how does the auth interceptor work|lib/services/api/api_client.dart" \
  "how is the order number generated|lib/services/oms/order_service.dart" \
  "where is the deep link handler|lib/core/deep_link_handler.dart" \
  "where is the theme defined|lib/theme/theme_colors.dart" \
  "how is analytics tracked|lib/services/analytics/user_analytics_service.dart" ; do
  Q="${pair%%|*}"; EXP="${pair##*|}"
  OUT=$(q "$Q")
  RANK=0; i=1
  for f in $OUT; do [ "$f" = "$EXP" ] && RANK=$i && break; i=$((i+1)); done
  echo "$RANK|$Q"
done
