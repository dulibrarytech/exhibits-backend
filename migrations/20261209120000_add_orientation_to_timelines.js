exports.up = function (knex) {
    return knex.schema.alterTable('tbl_timelines', table => {
        table.string('orientation', 20).notNullable().defaultTo('vertical');
    });
};

exports.down = function (knex) {
    return knex.schema.alterTable('tbl_timelines', table => {
        table.dropColumn('orientation');
    });
};
