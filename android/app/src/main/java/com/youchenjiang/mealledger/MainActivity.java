package com.youchenjiang.mealledger;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PurchasesPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
