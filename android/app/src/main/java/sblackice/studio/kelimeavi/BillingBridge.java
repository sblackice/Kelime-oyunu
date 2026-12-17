package sblackice.studio.kelimeavi;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.annotation.NonNull;

import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Uygulama içi satın alma köprüsü (Google Play Billing): elmas paketleri.
 * JavaScript tarafına window.AndroidBilling olarak açılır.
 *
 * Elmaslar yalnızca satın alma Google Play'de "tüketildikten" (consume) sonra verilir;
 * böylece aynı satın alma iki kez sayılmaz. Uygulama satın alma sırasında kapanırsa,
 * bir sonraki açılışta bekleyen satın alma bulunur ve elmaslar o zaman verilir.
 *
 * Play Store yoksa ya da ödeme hizmeti açılamazsa hiçbir şey çökmez:
 * isReady() false, getProducts() "[]", buy() false döner.
 *
 * Not: sunucu tarafında makbuz doğrulaması yoktur (bilinen sınırlama).
 */
final class BillingBridge {
    private static final String TAG = "KelimeAviBilling";
    static final String[] PRODUCT_IDS = {"gems_500", "gems_1200", "gems_2500", "gems_6500"};
    private static final int MAX_RETRIES = 4;
    private static final String MSG_PENDING = "Ödeme bekleniyor; onaylanınca elmasların eklenecek.";
    private static final String MSG_FAILED = "Satın alma tamamlanamadı.";

    private final MainActivity activity;
    private final WebView webView;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final List<String> pendingJs = new ArrayList<>();   // yalnızca ana iş parçacığında
    private final Set<String> consuming = Collections.synchronizedSet(new HashSet<>());
    // Tüketilmiş ama oyuna henüz ulaştırılamamış satın almalar (token → ürün kimliği). Kalıcıdır: uygulama
    // tüketme ile oyuna bildirme arasında kapanırsa (ya da etkinlik yeniden kurulursa) elmaslar kaybolmaz,
    // bir sonraki sayfa yüklenişinde verilir. Oyun onPurchase(...) true dönünce kayıttan silinir.
    private final SharedPreferences store;
    private final Set<String> delivering = new HashSet<>();   // yalnızca ana iş parçacığında

    private BillingClient client;
    private volatile boolean ready;
    private volatile Map<String, ProductDetails> products = Collections.emptyMap();
    private int retries;
    private boolean pageReady;
    private boolean destroyed;
    private boolean restoreDone;

    BillingBridge(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
        this.store = activity.getSharedPreferences("kelimeavi_billing", Context.MODE_PRIVATE);
        try {
            client = BillingClient.newBuilder(activity)
                    .setListener(this::onPurchasesUpdated)
                    .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                    .build();
            connect();
        } catch (Throwable t) {
            Log.w(TAG, "ödeme hizmeti başlatılamadı", t);
            client = null;
        }
    }

    // ---------- bağlantı ----------
    private void connect() {
        if (destroyed || client == null) return;
        try {
            client.startConnection(new BillingClientStateListener() {
                @Override
                public void onBillingSetupFinished(@NonNull BillingResult result) {
                    ui.post(() -> {
                        if (destroyed) return;
                        if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                            ready = true;
                            retries = 0;
                            queryProducts();
                            if (pageReady) {
                                restoreDone = true;
                                restorePurchases();
                            }
                        } else {
                            ready = false;
                            Log.w(TAG, "ödeme hizmeti hazır değil: " + result.getResponseCode() + " " + result.getDebugMessage());
                            // Play Store yoksa (BILLING_UNAVAILABLE) yeniden denemek anlamsız
                            if (result.getResponseCode() != BillingClient.BillingResponseCode.BILLING_UNAVAILABLE
                                    && result.getResponseCode() != BillingClient.BillingResponseCode.FEATURE_NOT_SUPPORTED) {
                                scheduleRetry();
                            }
                        }
                    });
                }

                @Override
                public void onBillingServiceDisconnected() {
                    ui.post(() -> {
                        ready = false;
                        scheduleRetry();
                    });
                }
            });
        } catch (Throwable t) {
            Log.w(TAG, "ödeme hizmetine bağlanılamadı", t);
            ready = false;
        }
    }

    private void scheduleRetry() {
        if (destroyed || retries >= MAX_RETRIES) return;
        long delay = 2000L << retries;   // 2, 4, 8, 16 sn
        retries++;
        ui.postDelayed(this::connect, delay);
    }

    // ---------- ürünler ----------
    private void queryProducts() {
        if (!ready || client == null) return;
        List<QueryProductDetailsParams.Product> list = new ArrayList<>();
        for (String id : PRODUCT_IDS) {
            list.add(QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(id)
                    .setProductType(BillingClient.ProductType.INAPP)
                    .build());
        }
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder().setProductList(list).build();
        try {
            client.queryProductDetailsAsync(params, (result, queryResult) -> {
                List<ProductDetails> detailsList = queryResult != null ? queryResult.getProductDetailsList() : null;
                Map<String, ProductDetails> map = new LinkedHashMap<>();
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK && detailsList != null) {
                    for (String id : PRODUCT_IDS) {
                        for (ProductDetails d : detailsList) {
                            if (id.equals(d.getProductId()) && d.getOneTimePurchaseOfferDetails() != null) map.put(id, d);
                        }
                    }
                } else {
                    Log.w(TAG, "ürünler alınamadı: " + result.getResponseCode() + " " + result.getDebugMessage());
                }
                products = Collections.unmodifiableMap(map);
                final String json = productsJson();
                ui.post(() -> js("onProducts(" + JSONObject.quote(json) + ")"));
            });
        } catch (Throwable t) {
            Log.w(TAG, "ürün sorgusu başarısız", t);
        }
    }

    private String productsJson() {
        JSONArray arr = new JSONArray();
        for (ProductDetails d : products.values()) {
            try {
                ProductDetails.OneTimePurchaseOfferDetails offer = d.getOneTimePurchaseOfferDetails();
                JSONObject o = new JSONObject();
                o.put("id", d.getProductId());
                o.put("price", offer != null ? offer.getFormattedPrice() : "");
                o.put("title", d.getName());
                arr.put(o);
            } catch (JSONException ignored) {
                // atla
            }
        }
        return arr.toString();
    }

    // ---------- satın alma sonuçları ----------
    private void onPurchasesUpdated(@NonNull BillingResult result, List<Purchase> purchases) {
        int code = result.getResponseCode();
        if (code == BillingClient.BillingResponseCode.OK && purchases != null) {
            for (Purchase p : purchases) handlePurchase(p, true);
        } else if (code == BillingClient.BillingResponseCode.USER_CANCELED) {
            ui.post(() -> purchaseResult("", false, ""));
        } else if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
            // Önceki bir satın alma tüketilmemiş: tüket ve elmasları ver
            ui.post(this::restorePurchases);
        } else {
            Log.w(TAG, "satın alma: " + code + " " + result.getDebugMessage());
            ui.post(() -> purchaseResult("", false, MSG_FAILED));
        }
    }

    private void handlePurchase(Purchase p, boolean reportPending) {
        List<String> ids = p.getProducts();
        final String id = ids != null && !ids.isEmpty() ? ids.get(0) : "";
        int state = p.getPurchaseState();
        if (state == Purchase.PurchaseState.PURCHASED) {
            consume(p, id, reportPending);
        } else if (state == Purchase.PurchaseState.PENDING) {
            if (reportPending) ui.post(() -> purchaseResult(id, false, MSG_PENDING));
        }
    }

    private void consume(Purchase p, String id, boolean reportFailure) {
        final String token = p.getPurchaseToken();
        if (client == null || token == null || !consuming.add(token)) return;   // aynı satın alma iki kez işlenmesin
        try {
            client.consumeAsync(ConsumeParams.newBuilder().setPurchaseToken(token).build(), (result, t) -> {
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                    // token "consuming" içinde kalır: aynı satın alma bu oturumda bir daha tüketilmeye çalışılmaz
                    store.edit().putString("u:" + token, id).commit();
                    ui.post(() -> deliver(token, id));
                } else {
                    consuming.remove(token);
                    Log.w(TAG, "tüketme başarısız: " + result.getResponseCode() + " " + result.getDebugMessage());
                    // Elmas verilmez; satın alma bir sonraki açılışta yeniden denenir
                    if (reportFailure) ui.post(() -> purchaseResult(id, false, MSG_FAILED));
                }
            });
        } catch (Throwable t) {
            consuming.remove(token);
            Log.w(TAG, "tüketme çağrısı başarısız", t);
        }
    }

    /** Uygulama kapanınca yarım kalan (ödenmiş ama tüketilmemiş) satın almaları tamamlar. */
    private void restorePurchases() {
        if (!ready || client == null || destroyed) return;
        try {
            client.queryPurchasesAsync(
                    QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),
                    (result, list) -> {
                        if (result.getResponseCode() != BillingClient.BillingResponseCode.OK || list == null) return;
                        for (Purchase p : list) handlePurchase(p, false);
                    });
        } catch (Throwable t) {
            Log.w(TAG, "satın alma sorgusu başarısız", t);
        }
    }

    /** Tüketilmiş satın almayı oyuna bildirir; oyun elmasları kaydedip true dönünce kalıcı kayıttan siler. */
    private void deliver(String token, String id) {
        if (destroyed || !pageReady || !delivering.add(token)) return;   // sayfa hazır olunca onPageReady yeniden dener
        String code = "window.__kelimeAviShop&&window.__kelimeAviShop.onPurchase("
                + JSONObject.quote(id) + ",true,\"\"," + JSONObject.quote(token) + ")";
        webView.evaluateJavascript(code, value -> {
            delivering.remove(token);
            if ("true".equals(value)) store.edit().remove("u:" + token).apply();
        });
    }

    private void deliverStored() {
        for (Map.Entry<String, ?> e : store.getAll().entrySet()) {
            if (e.getKey().startsWith("u:") && e.getValue() instanceof String) {
                deliver(e.getKey().substring(2), (String) e.getValue());
            }
        }
    }

    private void purchaseResult(String id, boolean ok, String message) {
        js("onPurchase(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(message) + ")");
    }

    // ---------- JavaScript'e bildirim (yalnızca ana iş parçacığında) ----------
    private void js(String call) {
        if (destroyed) return;
        String code = "window.__kelimeAviShop&&window.__kelimeAviShop." + call;
        if (!pageReady) {
            pendingJs.add(code);
            return;
        }
        webView.evaluateJavascript(code, null);
    }

    // ---------- oyunun (JavaScript) çağırdığı işlevler (arka plan iş parçacığında) ----------
    @JavascriptInterface
    public boolean isReady() {
        return ready;
    }

    @JavascriptInterface
    public String getProducts() {
        return ready ? productsJson() : "[]";
    }

    /** @return satın alma penceresi açılacaksa true; sonuç onPurchase(...) ile bildirilir */
    @JavascriptInterface
    public boolean buy(String id) {
        final ProductDetails d = id == null ? null : products.get(id);
        if (!ready || client == null || d == null) return false;
        ui.post(() -> {
            if (destroyed) return;
            try {
                List<BillingFlowParams.ProductDetailsParams> list = new ArrayList<>();
                list.add(BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(d).build());
                BillingResult r = client.launchBillingFlow(activity,
                        BillingFlowParams.newBuilder().setProductDetailsParamsList(list).build());
                if (r.getResponseCode() == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
                    restorePurchases();
                } else if (r.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                    Log.w(TAG, "satın alma başlatılamadı: " + r.getResponseCode() + " " + r.getDebugMessage());
                    purchaseResult("", false, MSG_FAILED);
                }
            } catch (Throwable t) {
                Log.w(TAG, "satın alma başlatılamadı", t);
                purchaseResult("", false, MSG_FAILED);
            }
        });
        return true;
    }

    // ---------- yaşam döngüsü (ana iş parçacığında) ----------
    void onPageReady() {
        if (destroyed) return;
        pageReady = true;
        for (String code : pendingJs) webView.evaluateJavascript(code, null);
        pendingJs.clear();
        deliverStored();
        if (!restoreDone && ready) {
            restoreDone = true;
            restorePurchases();
        }
    }

    void onResume() {
        // Bekleyen (PENDING) bir ödeme uygulama arka plandayken onaylanmış olabilir
        if (pageReady) restorePurchases();
    }

    void onDestroy() {
        destroyed = true;
        ready = false;
        ui.removeCallbacksAndMessages(null);
        pendingJs.clear();
        if (client != null) {
            try {
                client.endConnection();
            } catch (Throwable ignored) {
                // yok say
            }
        }
    }
}
