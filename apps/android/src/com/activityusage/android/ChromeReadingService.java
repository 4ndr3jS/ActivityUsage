package com.activityusage.android;

import android.view.accessibility.AccessibilityNodeInfo;
import java.util.ArrayDeque;
import java.util.regex.Pattern;

/**
 * Records the page title and URL of the visible Chrome page while the phone is
 * unlocked. It is intentionally site-agnostic; categories come from the user's
 * ActivityWatch rules, not from hardcoded domains in the app.
 */
public final class ChromeReadingService extends ReadingTrackingService {
    static final String CHROME = "com.android.chrome";
    private static final String URL_BAR = CHROME + ":id/url_bar";
    private static final String INCOGNITO_BADGE = CHROME + ":id/incognito_badge";
    private static final Pattern WEB_ADDRESS = Pattern.compile(
        "^(?:https?://)?(?:[\\w-]+\\.)+[a-z]{2,}(?::\\d+)?(?:[/?#]\\S*)?$",
        Pattern.CASE_INSENSITIVE);
    private String currentUrl;

    @Override
    protected String trackedPackage() { return CHROME; }

    @Override
    protected long inspectionDelayMs() { return 700; }

    @Override
    protected ActivityWatchOutbox createOutbox() {
        return new ActivityWatchOutbox(this, ActivityWatchOutbox.Source.CHROME);
    }

    @Override
    protected String currentUrl() { return currentUrl; }

    @Override
    protected String readTitle(AccessibilityNodeInfo root) {
        currentUrl = null;
        if (!root.findAccessibilityNodeInfosByViewId(INCOGNITO_BADGE).isEmpty()) return null;
        var addressBars = root.findAccessibilityNodeInfosByViewId(URL_BAR);
        if (addressBars.size() != 1) return null;
        var bar = addressBars.get(0);
        String address = text(bar.getText());
        if (bar.isFocused() || address == null || !WEB_ADDRESS.matcher(address).matches()) return null;
        currentUrl = address.matches("(?i)^https?://.*") ? address : "https://" + address;

        // Chromium exposes the document as a WebView. Read its accessible name
        // and skip the page contents.
        var nodes = new ArrayDeque<AccessibilityNodeInfo>();
        nodes.add(root);
        String title = null;
        boolean first = true;
        for (int visited = 0; !nodes.isEmpty() && visited < 160; visited++) {
            var node = nodes.removeFirst();
            boolean isRoot = first;
            first = false;
            try {
                if ("android.webkit.WebView".equals(text(node.getClassName()))) {
                    if (!node.isVisibleToUser()) continue;
                    String candidate = pageTitle(node.getContentDescription());
                    if (candidate == null) candidate = pageTitle(node.getText());
                    if (candidate == null) continue;
                    if (title != null && !title.equals(candidate)) return null;
                    title = candidate;
                    continue;
                }
                for (int i = 0; i < node.getChildCount(); i++) {
                    var child = node.getChild(i);
                    if (child != null) nodes.addLast(child);
                }
            } finally {
                if (!isRoot) node.recycle();
            }
        }
        return title;
    }

    private static String pageTitle(CharSequence value) {
        String title = text(value);
        return title != null && title.length() <= 160 &&
            title.indexOf('\n') < 0 && title.indexOf('\r') < 0 ? title : null;
    }

    private static String text(CharSequence value) {
        return value == null ? null : value.toString().trim();
    }
}
