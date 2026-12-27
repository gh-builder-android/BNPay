package com.example.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import kotlinx.coroutines.flow.Flow

@Dao
interface SmsQueueDao {
    @Query("SELECT * FROM sms_queue ORDER BY createdAtMs DESC LIMIT 100")
    fun observeRecent(): Flow<List<SmsQueueEntity>>

    @Query("SELECT COUNT(*) FROM sms_queue WHERE status IN ('PENDING', 'FAILED')")
    fun observePendingCount(): Flow<Int>

    @Query("SELECT COUNT(*) FROM sms_queue WHERE status = 'SENT'")
    fun observeSentCount(): Flow<Int>

    @Query("SELECT * FROM sms_queue WHERE status IN ('PENDING', 'FAILED') ORDER BY createdAtMs ASC LIMIT 50")
    suspend fun getPendingBatch(): List<SmsQueueEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(item: SmsQueueEntity): Long

    @Update
    suspend fun update(item: SmsQueueEntity)

    @Query("DELETE FROM sms_queue WHERE status IN ('SENT', 'IGNORED')")
    suspend fun clearCompleted()

    @Query("DELETE FROM sms_queue")
    suspend fun clearAll()
}
