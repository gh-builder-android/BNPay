package com.example.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(entities = [SmsQueueEntity::class], version = 1, exportSchema = false)
abstract class BNPayDatabase : RoomDatabase() {
    abstract fun smsQueueDao(): SmsQueueDao

    companion object {
        @Volatile
        private var INSTANCE: BNPayDatabase? = null

        fun getInstance(context: Context): BNPayDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    BNPayDatabase::class.java,
                    "bnpay_queue.db"
                ).build().also { INSTANCE = it }
            }
        }
    }
}
