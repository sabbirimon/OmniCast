/*
 * Audio-policy setup adapted from CallVault's VoipAudioPolicy.kt.
 * Copyright (C) 2026-present The CallVault Authors.
 * OmniCast transport adaptation, 2026.
 * GPL-3.0-or-later with the additional terms in src/vendor/callvault/LICENSE.
 * Corresponding reference source and notices are bundled in src/vendor/callvault.
 */
package tech.devline.omnicast.tools;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.AudioManager;
import android.os.Build;
import android.os.Looper;
import java.lang.reflect.Method;
import java.lang.reflect.InvocationTargetException;
import java.util.concurrent.atomic.AtomicBoolean;

public final class VoipCapture {
    private static Object policy;
    private static Class<?> policyClass;
    private static AudioRecord recorder;
    private static final AtomicBoolean running = new AtomicBoolean(true);

    private static AudioRecord openSink() throws Exception {
        Class<?> ruleClass = Class.forName("android.media.audiopolicy.AudioMixingRule");
        Class<?> rules = Class.forName("android.media.audiopolicy.AudioMixingRule$Builder");
        Object builder = rules.getConstructor().newInstance();
        rules.getMethod("setTargetMixRole", int.class).invoke(builder, 0);
        rules.getMethod("addMixRule", int.class, Object.class).invoke(builder, 1,
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).build());
        rules.getMethod("voiceCommunicationCaptureAllowed", boolean.class).invoke(builder, true);
        Object rule = rules.getMethod("build").invoke(builder);

        Class<?> mixClass = Class.forName("android.media.audiopolicy.AudioMix");
        Class<?> mixes = Class.forName("android.media.audiopolicy.AudioMix$Builder");
        Object mixBuilder = mixes.getConstructor(ruleClass).newInstance(rule);
        mixes.getMethod("setFormat", AudioFormat.class).invoke(mixBuilder, new AudioFormat.Builder()
                .setSampleRate(48000).setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build());
        // Loopback + render preserves ordinary call playback while copying it.
        mixes.getMethod("setRouteFlags", int.class).invoke(mixBuilder, 3);
        Object mix = mixes.getMethod("build").invoke(mixBuilder);

        policyClass = Class.forName("android.media.audiopolicy.AudioPolicy");
        Class<?> policies = Class.forName("android.media.audiopolicy.AudioPolicy$Builder");
        // A null Context keeps attribution attached to the ADB shell UID.
        Object policyBuilder = policies.getConstructor(Context.class).newInstance(new Object[] { null });
        policies.getMethod("addMix", mixClass).invoke(policyBuilder, mix);
        policy = policies.getMethod("build").invoke(policyBuilder);
        Method register = AudioManager.class.getDeclaredMethod("registerAudioPolicyStatic", policyClass);
        register.setAccessible(true);
        int result = (Integer) register.invoke(null, policy);
        if (result != 0) throw new IllegalStateException("Android rejected voice-communication capture. Code " + result);
        return (AudioRecord) policyClass.getMethod("createAudioRecordSink", mixClass).invoke(policy, mix);
    }

    private static void release() {
        running.set(false);
        if (recorder != null) {
            try { recorder.stop(); } catch (Exception ignored) { }
            try { recorder.release(); } catch (Exception ignored) { }
            recorder = null;
        }
        if (policy != null) {
            try {
                Method unregister = AudioManager.class.getDeclaredMethod("unregisterAudioPolicyAsyncStatic", policyClass);
                unregister.setAccessible(true);
                unregister.invoke(null, policy);
            } catch (Exception ignored) { }
            policy = null;
        }
    }

    public static void main(String[] args) {
        int exit = 0;
        try {
            if (Build.VERSION.SDK_INT < 34) throw new IllegalStateException("App-call loopback capture requires Android 14+.");
            Looper.prepareMainLooper();
            recorder = openSink();
            if (recorder == null || recorder.getState() != AudioRecord.STATE_INITIALIZED)
                throw new IllegalStateException("Android could not initialize the app-call audio sink.");
            recorder.startRecording();
            if (recorder.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING)
                throw new IllegalStateException("Android refused app-call audio capture.");
            Thread owner = new Thread(() -> {
                try { while (System.in.read() != -1 && running.get()) { } } catch (Exception ignored) { }
                running.set(false);
                try { recorder.stop(); } catch (Exception ignored) { }
            }, "omnicast-call-owner");
            owner.setDaemon(true);
            owner.start();
            System.err.println("OMNICAST_VOIP_READY");
            byte[] samples = new byte[9600];
            while (running.get()) {
                int count = recorder.read(samples, 0, samples.length);
                if (count > 0) System.out.write(samples, 0, count);
                else if (running.get()) throw new IllegalStateException("App-call capture stopped with audio error " + count);
            }
            System.out.flush();
        } catch (Throwable error) {
            Throwable cause = error instanceof InvocationTargetException ? error.getCause() : error;
            System.err.println("OMNICAST_VOIP_ERROR " + cause);
            exit = 1;
        } finally { release(); }
        System.exit(exit);
    }
}
