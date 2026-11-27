/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/zipmotor.json`.
 */
export type Zipmotor = {
  "address": "EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq",
  "metadata": {
    "name": "zipmotor",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Created with Anchor"
  },
  "instructions": [
    {
      "name": "createLease",
      "discriminator": [
        158,
        42,
        229,
        17,
        202,
        87,
        68,
        148
      ],
      "accounts": [
        {
          "name": "financier",
          "writable": true,
          "signer": true
        },
        {
          "name": "rider"
        },
        {
          "name": "mint"
        },
        {
          "name": "lease",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "vinHash"
              }
            ]
          }
        },
        {
          "name": "riderRecord",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "rider"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "vinHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "price",
          "type": "u64"
        },
        {
          "name": "installment",
          "type": "u64"
        },
        {
          "name": "periodSecs",
          "type": "i64"
        },
        {
          "name": "graceSecs",
          "type": "i64"
        }
      ]
    },
    {
      "name": "markDefault",
      "discriminator": [
        182,
        231,
        123,
        132,
        66,
        208,
        137,
        139
      ],
      "accounts": [
        {
          "name": "caller",
          "docs": [
            "Anyone may call this once the lease is past its grace window."
          ],
          "signer": true
        },
        {
          "name": "lease",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "lease.vinHash",
                "account": "lease"
              }
            ]
          }
        },
        {
          "name": "riderRecord",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "lease.rider",
                "account": "lease"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "payInstallment",
      "discriminator": [
        214,
        118,
        104,
        215,
        242,
        93,
        33,
        60
      ],
      "accounts": [
        {
          "name": "payer",
          "docs": [
            "Usually the rider; anyone (e.g. family) may pay on their behalf."
          ],
          "signer": true
        },
        {
          "name": "lease",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "lease.vinHash",
                "account": "lease"
              }
            ]
          }
        },
        {
          "name": "riderRecord",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "lease.rider",
                "account": "lease"
              }
            ]
          }
        },
        {
          "name": "mint"
        },
        {
          "name": "payerToken",
          "writable": true
        },
        {
          "name": "financierToken",
          "writable": true
        },
        {
          "name": "tokenProgram"
        }
      ],
      "args": []
    }
  ],
  "accounts": [
    {
      "name": "lease",
      "discriminator": [
        14,
        103,
        218,
        61,
        248,
        234,
        105,
        84
      ]
    },
    {
      "name": "riderRecord",
      "discriminator": [
        19,
        64,
        136,
        122,
        196,
        168,
        115,
        131
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "invalidTerms",
      "msg": "Lease terms are invalid"
    },
    {
      "code": 6001,
      "name": "alreadyCompleted",
      "msg": "Lease is already completed"
    },
    {
      "code": 6002,
      "name": "notPastDue",
      "msg": "Lease is not past due yet"
    },
    {
      "code": 6003,
      "name": "notActive",
      "msg": "Lease is not active"
    }
  ],
  "types": [
    {
      "name": "lease",
      "docs": [
        "One lease per bike. The PDA is seeded by the VIN hash, so a second",
        "financier cannot open a lease on the same bike: `init` fails."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vinHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "price",
            "type": "u64"
          },
          {
            "name": "installment",
            "type": "u64"
          },
          {
            "name": "periodSecs",
            "type": "i64"
          },
          {
            "name": "graceSecs",
            "type": "i64"
          },
          {
            "name": "paid",
            "type": "u64"
          },
          {
            "name": "nextDueTs",
            "type": "i64"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "leaseStatus"
              }
            }
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "leaseStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "active"
          },
          {
            "name": "defaulted"
          },
          {
            "name": "completed"
          }
        ]
      }
    },
    {
      "name": "riderRecord",
      "docs": [
        "Portable repayment history, readable by any financier."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "leasesCompleted",
            "type": "u32"
          },
          {
            "name": "onTime",
            "type": "u32"
          },
          {
            "name": "late",
            "type": "u32"
          },
          {
            "name": "defaults",
            "type": "u32"
          },
          {
            "name": "totalPaid",
            "type": "u64"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "leaseSeed",
      "type": "bytes",
      "value": "[108, 101, 97, 115, 101]"
    },
    {
      "name": "riderSeed",
      "type": "bytes",
      "value": "[114, 105, 100, 101, 114]"
    }
  ]
};
