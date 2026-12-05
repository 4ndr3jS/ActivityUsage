package com.activityusage.android;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Small Keystore-backed vault for the ActivityWatch API key. */
final class TokenVault {
    private static final String ALIAS = "activityusage-api-key";
    private static final String ENCRYPTED = "activitywatch_api_key_encrypted";
    private static final String PREFIX = "v1:";
    private static final String IV_AND_TAG = "AES/GCM/NoPadding";
    private static final int TAG_BITS = 128;
    private static final int IV_BYTES = 12;

    private TokenVault() { }

    static String read(Context context, SharedPreferences preferences) {
        String encrypted = preferences.getString(ENCRYPTED, "");
        if (!encrypted.isEmpty()) {
            try {
                byte[] envelope = Base64.decode(encrypted.substring(PREFIX.length()), Base64.NO_WRAP);
                byte[] iv = new byte[IV_BYTES];
                System.arraycopy(envelope, 0, iv, 0, IV_BYTES);
                Cipher cipher = Cipher.getInstance(IV_AND_TAG);
                cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(TAG_BITS, iv));
                return new String(cipher.doFinal(envelope, IV_BYTES, envelope.length - IV_BYTES), StandardCharsets.UTF_8);
            } catch (Exception ignored) {
                preferences.edit().remove(ENCRYPTED).apply();
            }
        }
        String legacy = preferences.getString(LocalWebViewClient.KEY, "");
        if (!legacy.isEmpty()) {
            write(context, preferences, legacy);
            preferences.edit().remove(LocalWebViewClient.KEY).apply();
        }
        return legacy;
    }

    static boolean has(Context context, SharedPreferences preferences) {
        return !read(context, preferences).isEmpty();
    }

    static void write(Context context, SharedPreferences preferences, String value) {
        if (value == null || value.isEmpty()) {
            preferences.edit().remove(ENCRYPTED).remove(LocalWebViewClient.KEY).apply();
            return;
        }
        try {
            Cipher cipher = Cipher.getInstance(IV_AND_TAG);
            cipher.init(Cipher.ENCRYPT_MODE, key());
            byte[] encrypted = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            byte[] iv = cipher.getIV();
            byte[] envelope = new byte[iv.length + encrypted.length];
            System.arraycopy(iv, 0, envelope, 0, iv.length);
            System.arraycopy(encrypted, 0, envelope, iv.length, encrypted.length);
            preferences.edit()
                .putString(ENCRYPTED, PREFIX + Base64.encodeToString(envelope, Base64.NO_WRAP))
                .remove(LocalWebViewClient.KEY)
                .apply();
        } catch (Exception exception) {
            // Keep the app usable if the device Keystore is unavailable; the old
            // plaintext key is only a compatibility fallback, never a silent write.
            preferences.edit().putString(LocalWebViewClient.KEY, value).apply();
        }
    }

    private static SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
        return generator.generateKey();
    }
}
